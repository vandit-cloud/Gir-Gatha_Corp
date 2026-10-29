"use server";

import { Prisma, GradeLedgerTxnType, LedgerTxnType, type Grade } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth/guard";
import { assertSeparateApprover } from "@/lib/services/approval-policy";
import { writeAuditLog } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/validators/common";
import { actionError } from "@/lib/validators/common";
import { warehouseWastageSchema, wastageDecisionSchema } from "@/lib/validators/wastage";
import { applyGradeStockMovement, getItemGradeStock } from "@/lib/services/produce-inventory";
import { applyStockMovement, getWarehouseStock, isNegativeStockAllowed } from "@/lib/services/inventory";
import { nextDocumentNumber } from "@/lib/numbering";
import { notifyRoleByName } from "@/lib/services/notifications";

// A single warehouse disposal that wipes out more than this share of the
// grade's pre-disposal balance is flagged as high wastage (chosen threshold —
// the build doc does not specify one; mirrors the ratio-based check used for
// sorting-floor wastage in sorting-actions.ts).
const HIGH_WASTAGE_RATIO = 0.25;

export type DisposableStock = {
  /** Total stock of the item in the warehouse (ItemWarehouseStock). */
  total: number;
  grades: { grade: string; quantity: number }[];
  /** Stock not split into any grade, e.g. received through Stock Inward rather than sorting. */
  ungraded: number;
};

/**
 * Stock a disposal can draw on: the item's grade balances plus the ungraded
 * remainder of its warehouse total. Stock Inward only raises the total, so an
 * item that never went through sorting has all of its stock ungraded.
 */
async function getDisposableStock(itemId: string, warehouseId: string): Promise<DisposableStock> {
  const [grades, total] = await Promise.all([
    getItemGradeStock(itemId, warehouseId),
    getWarehouseStock(prisma, itemId, warehouseId),
  ]);
  const graded = grades.reduce((sum, g) => sum + Math.max(g.quantity, 0), 0);
  return { total: Number(total), grades, ungraded: Math.max(Number(total) - graded, 0) };
}

function gradeBalance(stock: DisposableStock, grade: Grade) {
  return Math.max(stock.grades.find((g) => g.grade === grade)?.quantity ?? 0, 0);
}

/**
 * Returns the item's stock at a warehouse (total, per grade and ungraded), so
 * the "Record Disposal" form can show what is available and what will remain;
 * `createWarehouseWastageAction` repeats the check at submit time.
 */
export async function getItemGradeBalancesAction(
  itemId: string,
  warehouseId: string,
): Promise<ActionResult<DisposableStock>> {
  try {
    await requirePermission("WASTAGE_VIEW");
    if (!itemId || !warehouseId) return { ok: true, data: { total: 0, grades: [], ungraded: 0 } };
    return { ok: true, data: await getDisposableStock(itemId, warehouseId) };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Records a standalone warehouse disposal (dumping stock already in
 * inventory — `Wastage.stage = WAREHOUSE`), as opposed to sorting-floor
 * waste which `submitSortingAction` creates automatically. Validates the
 * requested quantity against the chosen grade's balance plus the item's
 * ungraded stock, then decrements the grade first (`applyGradeStockMovement`,
 * `DISPOSAL`) and takes any remainder from ungraded stock
 * (`applyStockMovement`, `DAMAGED_DISPOSED`). Either way the item's total
 * inventory (Item.currentStock / warehouse stock) drops by the full quantity.
 */
export async function createWarehouseWastageAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("WASTAGE_CREATE");
    const data = warehouseWastageSchema.parse(input);

    const item = await prisma.item.findUnique({ where: { id: data.itemId }, select: { id: true, name: true } });
    if (!item) throw new Error("Item not found.");

    const warehouse = await prisma.warehouse.findUnique({ where: { id: data.warehouseId }, select: { id: true } });
    if (!warehouse) throw new Error("Warehouse not found.");

    if (data.supplierId) {
      const supplier = await prisma.supplier.findUnique({ where: { id: data.supplierId }, select: { id: true } });
      if (!supplier) throw new Error("Vendor not found.");
    }

    const date = new Date(data.date);
    if (Number.isNaN(date.getTime())) throw new Error("Invalid date.");

    const stock = await getDisposableStock(data.itemId, data.warehouseId);
    const gradeAvailable = gradeBalance(stock, data.grade);
    const available = gradeAvailable + stock.ungraded;
    if (data.quantity > available) {
      const allowNegative = await isNegativeStockAllowed();
      if (!allowNegative) {
        throw new Error(
          `Insufficient stock for ${item.name}: available ${available.toLocaleString()}, requested ${data.quantity.toLocaleString()}.`,
        );
      }
    }
    // Take from the chosen grade first; the rest comes out of ungraded stock.
    const quantity = new Prisma.Decimal(data.quantity);
    const fromGrade = Prisma.Decimal.min(quantity, gradeAvailable);
    const fromUngraded = quantity.minus(fromGrade);

    const created = await prisma.$transaction(async (tx) => {
      const wastageNumber = await nextDocumentNumber(tx, "WASTAGE");
      const wastage = await tx.wastage.create({
        data: {
          wastageNumber,
          stage: "WAREHOUSE",
          itemId: data.itemId,
          warehouseId: data.warehouseId,
          supplierId: data.supplierId || null,
          quantity: data.quantity,
          reason: data.reason,
          disposalMethod: data.disposalMethod || null,
          date,
          recordedById: user.id,
          remarks: data.remarks || null,
        },
      });

      if (fromGrade.gt(0)) {
        await applyGradeStockMovement(tx, {
          itemId: data.itemId,
          warehouseId: data.warehouseId,
          grade: data.grade,
          transactionType: GradeLedgerTxnType.DISPOSAL,
          direction: "DECREASE",
          quantity: fromGrade,
          referenceType: "WASTAGE",
          referenceId: wastage.id,
          referenceNumber: wastageNumber,
          userId: user.id,
          reason: data.reason,
        });
      }
      if (fromUngraded.gt(0)) {
        await applyStockMovement(tx, {
          itemId: data.itemId,
          warehouseId: data.warehouseId,
          transactionType: LedgerTxnType.DAMAGED_DISPOSED,
          quantity: fromUngraded,
          referenceType: "WASTAGE",
          referenceId: wastage.id,
          referenceNumber: wastageNumber,
          userId: user.id,
          reason: data.reason,
        });
      }

      // Disposal takes effect immediately (inventory must reflect real-world
      // stock right away), but a Store Manager still reviews the record after
      // the fact — this Approval row is what the Approval Center's Wastage
      // row acts on. A rejection does not reverse the stock movement; a
      // disputed disposal is corrected through Stock Adjustment like any
      // other stock discrepancy.
      await tx.approval.create({
        data: {
          entityType: "Wastage",
          entityId: wastage.id,
          requestedById: user.id,
          wastageFk: wastage.id,
        },
      });

      return wastage;
    });

    if (available > 0 && data.quantity / available > HIGH_WASTAGE_RATIO) {
      await notifyRoleByName("Store Manager", {
        type: "HIGH_WASTAGE",
        title: "High wastage in warehouse disposal",
        message: `${data.quantity.toLocaleString()} of ${item.name} (${data.grade}) disposed — ${Math.round((data.quantity / available) * 100)}% of the available balance.`,
        entityType: "Wastage",
        entityId: created.id,
      });
    } else {
      await notifyRoleByName("Store Manager", {
        type: "PENDING_APPROVAL",
        title: "Wastage disposal pending review",
        message: `${created.wastageNumber} — ${data.quantity.toLocaleString()} of ${item.name} (${data.grade}) is awaiting review.`,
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
