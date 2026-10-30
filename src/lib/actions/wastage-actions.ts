"use server";

import { Prisma, InwardStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth/guard";
import { assertSeparateApprover } from "@/lib/services/approval-policy";
import { writeAuditLog } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/validators/common";
import { actionError } from "@/lib/validators/common";
import { warehouseWastageSchema, wastageDecisionSchema } from "@/lib/validators/wastage";
import { applyStockMovement } from "@/lib/services/inventory";
import { EDIT_REVERSAL_TYPE } from "@/lib/services/document-stock";
import { reverseReceiptFromPurchaseOrder } from "@/lib/services/purchase-order";
import { nextDocumentNumber } from "@/lib/numbering";
import { notifyRoleByName } from "@/lib/services/notifications";

// A single disposal that wipes out more than this share of its inward line is
// flagged as high wastage (chosen threshold — the build doc does not specify
// one; mirrors the ratio-based check used for sorting-floor wastage in
// sorting-actions.ts).
const HIGH_WASTAGE_RATIO = 0.25;

export type DisposableInwardLine = {
  inwardItemId: string;
  inwardNumber: string;
  date: string;
  supplierId: string | null;
  supplierName: string | null;
  /** What the line still holds: its quantity after earlier wastage. */
  quantity: number;
  wastageQty: number;
};

/**
 * Received inward lines of an item at a warehouse that still have quantity left,
 * newest first — the entries the "Record Disposal" form can take wastage out of.
 */
export async function getDisposableInwardLinesAction(
  itemId: string,
  warehouseId: string,
): Promise<ActionResult<DisposableInwardLine[]>> {
  try {
    await requirePermission("WASTAGE_VIEW");
    if (!itemId || !warehouseId) return { ok: true, data: [] };
    const lines = await prisma.stockInwardItem.findMany({
      where: { itemId, quantity: { gt: 0 }, inward: { warehouseId, status: InwardStatus.RECEIVED } },
      select: {
        id: true,
        quantity: true,
        wastageQty: true,
        inward: {
          select: { inwardNumber: true, date: true, supplierId: true, supplier: { select: { companyName: true } } },
        },
      },
      orderBy: [{ inward: { date: "desc" } }, { inward: { inwardNumber: "desc" } }],
    });
    return {
      ok: true,
      data: lines.map((line) => ({
        inwardItemId: line.id,
        inwardNumber: line.inward.inwardNumber,
        date: line.inward.date.toISOString(),
        supplierId: line.inward.supplierId,
        supplierName: line.inward.supplier?.companyName ?? null,
        quantity: Number(line.quantity),
        wastageQty: Number(line.wastageQty),
      })),
    };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Records a warehouse disposal (`Wastage.stage = WAREHOUSE`) against a received
 * inward line, so wastage always ends up in one place whichever screen records
 * it: the quantity moves from the line's `quantity` to its `wastageQty`, exactly
 * as if it had been typed into the inward's Wastage box. Stock and the PO receipt
 * are corrected the way an edit of that inward would correct them (an inward
 * edit-reversal ledger row, so inward totals in reports drop too).
 */
export async function createWarehouseWastageAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("WASTAGE_CREATE");
    const data = warehouseWastageSchema.parse(input);

    const date = new Date(data.date);
    if (Number.isNaN(date.getTime())) throw new Error("Invalid date.");

    if (data.supplierId) {
      const supplier = await prisma.supplier.findUnique({ where: { id: data.supplierId }, select: { id: true } });
      if (!supplier) throw new Error("Vendor not found.");
    }

    const quantity = new Prisma.Decimal(data.quantity);

    const { created, itemName, lineQuantityBefore } = await prisma.$transaction(async (tx) => {
      const line = await tx.stockInwardItem.findUnique({
        where: { id: data.inwardItemId },
        include: { item: { select: { name: true } }, inward: true },
      });
      // Editing an inward recreates its lines, so a form opened before that edit holds a stale id.
      if (!line) throw new Error("That inward entry has changed. Reopen the form and pick it again.");
      const { inward } = line;
      if (line.itemId !== data.itemId || inward.warehouseId !== data.warehouseId) {
        throw new Error("The inward entry does not match the selected item and warehouse.");
      }
      if (inward.status !== InwardStatus.RECEIVED) {
        throw new Error(`Inward ${inward.inwardNumber} is not received, so it has no stock to dispose of.`);
      }
      if (quantity.gt(line.quantity)) {
        throw new Error(
          `Inward ${inward.inwardNumber} only has ${Number(line.quantity).toLocaleString()} of ${line.item.name} left.`,
        );
      }

      // The PO only counted the line up to what its PO line had left, so it gives back
      // just the part of the wastage that eats into that counted amount.
      const poReceivedBefore = new Prisma.Decimal(line.poReceivedQty);
      const poReceivedAfter = Prisma.Decimal.min(poReceivedBefore, new Prisma.Decimal(line.quantity).minus(quantity));
      const poGiveBack = poReceivedBefore.minus(poReceivedAfter);

      await tx.stockInwardItem.update({
        where: { id: line.id },
        data: { quantity: { decrement: quantity }, wastageQty: { increment: quantity }, poReceivedQty: poReceivedAfter },
      });

      const wastageNumber = await nextDocumentNumber(tx, "WASTAGE");
      const wastage = await tx.wastage.create({
        data: {
          wastageNumber,
          stage: "WAREHOUSE",
          itemId: data.itemId,
          warehouseId: data.warehouseId,
          inwardId: inward.id,
          supplierId: data.supplierId || inward.supplierId || null,
          quantity,
          reason: data.reason,
          disposalMethod: data.disposalMethod || null,
          date,
          recordedById: user.id,
          remarks: data.remarks || null,
        },
      });

      // Throws InsufficientStockError if the stock has already gone out of the warehouse.
      await applyStockMovement(tx, {
        itemId: data.itemId,
        warehouseId: data.warehouseId,
        transactionType: EDIT_REVERSAL_TYPE.StockInward,
        quantity,
        referenceType: "StockInward",
        referenceId: inward.id,
        referenceNumber: inward.inwardNumber,
        userId: user.id,
        reason: `Wastage ${wastageNumber}`,
      });

      if (inward.purchaseOrderId && line.poItemId && poGiveBack.gt(0)) {
        await reverseReceiptFromPurchaseOrder(tx, {
          poId: inward.purchaseOrderId,
          receipts: [{ poItemId: line.poItemId, quantity: poGiveBack }],
        });
      }

      // Disposal takes effect immediately (inventory must reflect real-world
      // stock right away), but a Store Manager still reviews the record after
      // the fact — this Approval row is what the Approval Center's Wastage
      // row acts on. A rejection does not reverse the stock movement; a
      // disputed disposal is corrected by editing the inward's wastage.
      await tx.approval.create({
        data: {
          entityType: "Wastage",
          entityId: wastage.id,
          requestedById: user.id,
          wastageFk: wastage.id,
        },
      });

      return { created: wastage, itemName: line.item.name, lineQuantityBefore: Number(line.quantity) };
    });

    const share = lineQuantityBefore > 0 ? data.quantity / lineQuantityBefore : 0;
    if (share > HIGH_WASTAGE_RATIO) {
      await notifyRoleByName("Store Manager", {
        type: "HIGH_WASTAGE",
        title: "High wastage in warehouse disposal",
        message: `${data.quantity.toLocaleString()} of ${itemName} disposed — ${Math.round(share * 100)}% of its inward entry.`,
        entityType: "Wastage",
        entityId: created.id,
      });
    } else {
      await notifyRoleByName("Store Manager", {
        type: "PENDING_APPROVAL",
        title: "Wastage disposal pending review",
        message: `${created.wastageNumber} — ${data.quantity.toLocaleString()} of ${itemName} is awaiting review.`,
        entityType: "Wastage",
        entityId: created.id,
      });
    }

    await writeAuditLog({
      userId: user.id,
      action: "CREATE",
      entityType: "Wastage",
      entityId: created.id,
      newValues: data,
    });

    revalidatePath("/wastage");
    revalidatePath("/stock/inward");
    return { ok: true, data: { id: created.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function approveWastageAction(id: string, comment?: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("WASTAGE_APPROVE");

    const wastage = await prisma.wastage.findUnique({
      where: { id },
      include: { approvals: { where: { decision: "PENDING" }, orderBy: { requestedAt: "desc" }, take: 1 } },
    });
    if (!wastage) return { ok: false, error: "Wastage record not found." };
    const approval = wastage.approvals[0];
    if (!approval) return { ok: false, error: "This wastage record has no pending approval." };
    await assertSeparateApprover(prisma, user.id, [wastage.recordedById, approval.requestedById]);

    await prisma.approval.update({
      where: { id: approval.id },
      data: { decision: "APPROVED", decidedById: user.id, decidedAt: new Date(), comment: comment || undefined },
    });

    await writeAuditLog({
      userId: user.id,
      action: "APPROVE",
      entityType: "Wastage",
      entityId: id,
    });
    revalidatePath("/wastage");
    revalidatePath("/settings/approvals");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function rejectWastageAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("WASTAGE_APPROVE");
    const { id, comment } = wastageDecisionSchema.parse(input);
    if (!comment) return { ok: false, error: "A reason is required to reject a wastage record." };

    const wastage = await prisma.wastage.findUnique({
      where: { id },
      include: { approvals: { where: { decision: "PENDING" }, orderBy: { requestedAt: "desc" }, take: 1 } },
    });
    if (!wastage) return { ok: false, error: "Wastage record not found." };
    const approval = wastage.approvals[0];
    if (!approval) return { ok: false, error: "This wastage record has no pending approval." };

    await prisma.approval.update({
      where: { id: approval.id },
      data: { decision: "REJECTED", decidedById: user.id, decidedAt: new Date(), comment },
    });

    await writeAuditLog({
      userId: user.id,
      action: "REJECT",
      entityType: "Wastage",
      entityId: id,
      newValues: { comment },
    });
    revalidatePath("/wastage");
    revalidatePath("/settings/approvals");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}
