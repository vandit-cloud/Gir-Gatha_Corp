"use server";

import { Prisma, InwardStatus, ApprovalDecision, POStatus, WastageStage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth/guard";
import { writeAuditLog } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import { followUpInwardNumber, nextDocumentNumber, releaseDocumentNumber } from "@/lib/numbering";
import { applyStockMovement, InsufficientStockError } from "@/lib/services/inventory";
import { receiveLinesAgainstPurchaseOrder, reverseReceiptFromPurchaseOrder } from "@/lib/services/purchase-order";
import { logInwardWastageChanges } from "@/lib/services/inward-wastage";
import { goodQtyChanges } from "@/lib/services/inward-stock-sync";
import { notifyRoleByName } from "@/lib/services/notifications";
import { validateUpload, uploadObject, getSignedDownloadUrl, deleteObject } from "@/lib/storage";
import type { ActionResult } from "@/lib/validators/common";
import { actionError } from "@/lib/validators/common";
import { createInwardSchema, updateInwardSchema, type CreateInwardInput } from "@/lib/validators/stock-inward";
import { assertSeparateApprover } from "@/lib/services/approval-policy";

/**
 * Statuses an inward can still be edited in. Editing a RECEIVED inward corrects only the
 * vendor's side (its lines and PO receipts), never warehouse stock (see updateInwardAction).
 */
const EDITABLE_INWARD_STATUSES: InwardStatus[] = [InwardStatus.DRAFT, InwardStatus.APPROVED, InwardStatus.RECEIVED];

function computeLineTotal(quantity: number, rate?: number | null, taxPercent?: number | null) {
  if (rate == null) return null;
  const base = quantity * rate;
  const tax = taxPercent ? base * (taxPercent / 100) : 0;
  return base + tax;
}

/**
 * An inward raised against a PO must reference an open PO (APPROVED /
 * PARTIALLY_RECEIVED) from the same supplier, and every line's poItemId must
 * be a line of THAT PO for the same item. Quantities are counted on the PO at
 * receipt time by receiveLinesAgainstPurchaseOrder (capped at what each PO
 * line has left), since other inwards may be received in between.
 *
 * `currentPoId` is the PO an edited inward is already linked to: it stays usable after
 * another inward has fully received it, so the inward can still be edited and received.
 */
async function assertInwardPoLinkage(
  tx: Prisma.TransactionClient,
  data: CreateInwardInput,
  currentPoId: string | null = null,
) {
  const linkedLines = data.items.filter((item) => item.poItemId);
  if (!data.purchaseOrderId) {
    if (linkedLines.length > 0) throw new Error("Purchase order lines can only be used on an inward linked to that purchase order.");
    return;
  }

  const po = await tx.purchaseOrder.findUnique({ where: { id: data.purchaseOrderId }, include: { items: true } });
  if (!po) throw new Error("Selected purchase order was not found.");
  const keepsFullyReceivedPo = po.status === POStatus.RECEIVED && po.id === currentPoId;
  if (po.status !== POStatus.APPROVED && po.status !== POStatus.PARTIALLY_RECEIVED && !keepsFullyReceivedPo) {
    throw new Error(`Purchase order ${po.poNumber} is not open for receiving.`);
  }
  if (data.supplierId && data.supplierId !== po.supplierId) {
    throw new Error(`Purchase order ${po.poNumber} belongs to a different supplier.`);
  }

  const poItemsById = new Map(po.items.map((line) => [line.id, line]));
  for (const item of linkedLines) {
    const poItem = poItemsById.get(item.poItemId as string);
    if (!poItem) throw new Error(`A line item does not belong to purchase order ${po.poNumber}.`);
    if (poItem.itemId !== item.itemId) {
      throw new Error(`A line item does not match the item on its purchase order ${po.poNumber} line.`);
    }
  }
}

/**
 * The first inward of a follow-up's delivery set. Picking a follow-up (…/B) as the parent
 * still files the new delivery under the first one, so the set never nests.
 */
async function resolveFollowUpRoot(tx: Prisma.TransactionClient, data: CreateInwardInput) {
  const picked = await tx.stockInward.findUnique({
    where: { id: data.parentInwardId as string },
    select: { id: true, parentInwardId: true },
  });
  if (!picked) throw new Error("The earlier inward this delivery follows was not found.");
  const root = await tx.stockInward.findUniqueOrThrow({
    where: { id: picked.parentInwardId ?? picked.id },
    include: { followUps: { select: { inwardNumber: true } } },
  });
  if (root.status === InwardStatus.CANCELLED) {
    throw new Error(`${root.inwardNumber} is cancelled, so it can't take a next delivery. Raise a new inward instead.`);
  }
  if (root.supplierId && data.supplierId !== root.supplierId) {
    throw new Error(`A next delivery must be from the same supplier as ${root.inwardNumber}.`);
  }
  return root;
}

export async function createInwardAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("STOCK_INWARD_CREATE");
    const data = createInwardSchema.parse(input);

    const created = await prisma.$transaction(async (tx) => {
      const root = data.parentInwardId ? await resolveFollowUpRoot(tx, data) : null;
      // A follow-up stays on its set's PO even after an earlier delivery fully received it.
      await assertInwardPoLinkage(tx, data, root?.purchaseOrderId ?? null);
      const inwardNumber = root
        ? followUpInwardNumber(root.inwardNumber, root.followUps.map((f) => f.inwardNumber))
        : await nextDocumentNumber(tx, "STOCK_INWARD");
      return tx.stockInward.create({
        data: {
          inwardNumber,
          parentInwardId: root?.id ?? null,
          date: new Date(data.date),
          supplierId: data.supplierId || null,
          purchaseOrderId: data.purchaseOrderId || null,
          invoiceNumber: data.invoiceNumber || null,
          vehicleId: data.vehicleId || null,
          driverId: data.driverId || null,
          warehouseId: data.warehouseId,
          receivedById: user.id,
          remarks: data.remarks || null,
          status: InwardStatus.DRAFT,
          items: {
            create: data.items.map((item) => {
              const total = computeLineTotal(item.quantity, item.rate, item.taxPercent);
              return {
                itemId: item.itemId,
                poItemId: item.poItemId || null,
                quantity: new Prisma.Decimal(item.quantity),
                wastageQty: new Prisma.Decimal(item.wastageQty),
                unit: item.unit,
                batchNumber: item.batchNumber || null,
                serialNumber: item.serialNumber || null,
                expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
                rate: item.rate != null ? new Prisma.Decimal(item.rate) : null,
                taxPercent: item.taxPercent != null ? new Prisma.Decimal(item.taxPercent) : null,
                total: total != null ? new Prisma.Decimal(total) : null,
              };
            }),
          },
        },
      });
    });

    await writeAuditLog({
      userId: user.id,
      action: "CREATE",
      entityType: "StockInward",
      entityId: created.id,
      newValues: data,
    });
    revalidatePath("/stock/inward");
    if (data.parentInwardId) revalidatePath(`/stock/inward/${data.parentInwardId}`);
    return { ok: true, data: { id: created.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function updateInwardAction(
  id: string,
  input: unknown,
  /** Received inward only: also move warehouse stock by what this edit changed (see inward-stock-sync). */
  options: { syncStock?: boolean } = {},
): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("STOCK_INWARD_EDIT");
    const data = updateInwardSchema.parse(input);
    const syncStock = options.syncStock === true;

    await prisma.$transaction(async (tx) => {
      const existing = await tx.stockInward.findUniqueOrThrow({ where: { id }, include: { items: true } });
      if (!EDITABLE_INWARD_STATUSES.includes(existing.status)) {
        throw new Error("Only draft, approved or received inwards can be edited.");
      }
      const received = existing.status === InwardStatus.RECEIVED;
      // Warehouse stock moves once, when the inward is received. After that an edit only
      // changes the vendor's side, so where the stock went and which items it was must stay put.
      if (received) {
        if (data.warehouseId !== existing.warehouseId) {
          throw new Error("The warehouse of a received inward can't be changed. Use a stock transfer to move the stock.");
        }
        const itemList = (lines: readonly { itemId: string }[]) => lines.map((l) => l.itemId).sort().join("|");
        if (itemList(data.items) !== itemList(existing.items)) {
          throw new Error(
            "Items can't be added, removed or swapped on a received inward. Raise a new inward for a missed item, or use a stock adjustment.",
          );
        }
      }
      // Give back this inward's old PO receipts first, so the linkage and remaining-qty
      // checks below see the PO as if this inward had never been received.
      if (received && existing.purchaseOrderId) {
        await reverseReceiptFromPurchaseOrder(tx, {
          poId: existing.purchaseOrderId,
          receipts: existing.items
            .filter((item) => item.poItemId && new Prisma.Decimal(item.poReceivedQty).gt(0))
            .map((item) => ({ poItemId: item.poItemId as string, quantity: item.poReceivedQty })),
        });
      }
      await assertInwardPoLinkage(tx, data, existing.purchaseOrderId);

      // Receive the edited lines again, each counted on the PO only up to what its line has left.
      const poReceived =
        received && data.purchaseOrderId
          ? await receiveLinesAgainstPurchaseOrder(tx, {
              poId: data.purchaseOrderId,
              lines: data.items.map((item) => ({ poItemId: item.poItemId || null, quantity: item.quantity })),
            })
          : data.items.map(() => new Prisma.Decimal(0));

      await tx.stockInwardItem.deleteMany({ where: { inwardId: id } });
      await tx.stockInward.update({
        where: { id },
        data: {
          date: new Date(data.date),
          supplierId: data.supplierId || null,
          purchaseOrderId: data.purchaseOrderId || null,
          invoiceNumber: data.invoiceNumber || null,
          vehicleId: data.vehicleId || null,
          driverId: data.driverId || null,
          warehouseId: data.warehouseId,
          remarks: data.remarks || null,
          items: {
            create: data.items.map((item, index) => {
              const total = computeLineTotal(item.quantity, item.rate, item.taxPercent);
              return {
                itemId: item.itemId,
                poItemId: item.poItemId || null,
                quantity: new Prisma.Decimal(item.quantity),
                wastageQty: new Prisma.Decimal(item.wastageQty),
                poReceivedQty: poReceived[index],
                unit: item.unit,
                batchNumber: item.batchNumber || null,
                serialNumber: item.serialNumber || null,
                expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
                rate: item.rate != null ? new Prisma.Decimal(item.rate) : null,
                taxPercent: item.taxPercent != null ? new Prisma.Decimal(item.taxPercent) : null,
                total: total != null ? new Prisma.Decimal(total) : null,
              };
            }),
          },
        },
      });

      // Warehouse stock moves only when the user left "Update warehouse stock" ticked, and only by
      // what this edit changed; otherwise corrections go through a stock adjustment or transfer.
      if (received && syncStock) {
        for (const { itemId, change, wastageUp } of goodQtyChanges(existing.items, data.items)) {
          try {
            await applyStockMovement(tx, {
              itemId,
              warehouseId: existing.warehouseId,
              transactionType: change > 0 ? "INWARD" : "ADJUSTMENT_NEGATIVE",
              quantity: Math.abs(change),
              referenceType: "StockInward",
              referenceId: id,
              referenceNumber: existing.inwardNumber,
              userId: user.id,
              // "Wastage ..." removals are listed on the Damaged Stock report.
              reason:
                change < 0 && wastageUp
                  ? `Wastage on ${existing.inwardNumber} removed from warehouse`
                  : `Edit of ${existing.inwardNumber}`,
            });
          } catch (error) {
            if (error instanceof InsufficientStockError) {
              throw new Error(
                `${error.message} Part of this delivery has already gone out of the warehouse. Untick "Update warehouse stock" to save the vendor's side only, then correct the warehouse with a Stock Adjustment if needed.`,
              );
            }
            throw error;
          }
        }
      }
      if (received) {
        await logInwardWastageChanges(tx, {
          inward: { id, warehouseId: data.warehouseId, supplierId: data.supplierId || null },
          userId: user.id,
          before: existing.items,
          after: data.items,
        });
      }
    });

    await writeAuditLog({
      userId: user.id,
      action: "EDIT",
      entityType: "StockInward",
      entityId: id,
      newValues: data,
    });
    revalidatePath(`/stock/inward/${id}`);
    revalidatePath("/stock/inward");
    revalidatePath("/dashboard");
    revalidatePath("/wastage");
    return { ok: true, data: { id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function submitInwardForApprovalAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_INWARD_EDIT");

    const inward = await prisma.$transaction(async (tx) => {
      const existing = await tx.stockInward.findUniqueOrThrow({ where: { id } });
      if (existing.status !== InwardStatus.DRAFT) {
        throw new Error("Only draft inwards can be submitted for approval.");
      }
      const updated = await tx.stockInward.update({
        where: { id },
        data: { status: InwardStatus.PENDING },
      });
      await tx.approval.create({
        data: {
          entityType: "StockInward",
          entityId: id,
          inwardFk: id,
          requestedById: user.id,
        },
      });
      return updated;
    });

    await writeAuditLog({
      userId: user.id,
      action: "EDIT",
      entityType: "StockInward",
      entityId: id,
      newValues: { status: "PENDING" },
    });
    await notifyRoleByName("Store Manager", {
      type: "PENDING_APPROVAL",
      title: "Stock Inward pending approval",
      message: `Inward ${inward.inwardNumber} is awaiting approval.`,
      entityType: "StockInward",
      entityId: id,
    });
    revalidatePath(`/stock/inward/${id}`);
    revalidatePath("/stock/inward");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function approveInwardAction(id: string, comment?: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_INWARD_APPROVE");

    await prisma.$transaction(async (tx) => {
      const existing = await tx.stockInward.findUniqueOrThrow({ where: { id } });
      if (existing.status !== InwardStatus.PENDING) {
        throw new Error("Only inwards pending approval can be approved.");
      }
      const approval = await tx.approval.findFirst({
        where: { inwardFk: id, decision: ApprovalDecision.PENDING },
        orderBy: { requestedAt: "desc" },
      });
      await assertSeparateApprover(tx, user.id, [existing.receivedById, approval?.requestedById]);
      if (approval) {
        await tx.approval.update({
          where: { id: approval.id },
          data: {
            decision: ApprovalDecision.APPROVED,
            decidedById: user.id,
            decidedAt: new Date(),
            comment: comment || null,
          },
        });
      }
      await tx.stockInward.update({ where: { id }, data: { status: InwardStatus.APPROVED } });
    });

    await writeAuditLog({ userId: user.id, action: "APPROVE", entityType: "StockInward", entityId: id });
    revalidatePath(`/stock/inward/${id}`);
    revalidatePath("/stock/inward");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function rejectInwardAction(id: string, comment: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_INWARD_APPROVE");

    await prisma.$transaction(async (tx) => {
      const existing = await tx.stockInward.findUniqueOrThrow({ where: { id } });
      if (existing.status !== InwardStatus.PENDING) {
        throw new Error("Only inwards pending approval can be rejected.");
      }
      const approval = await tx.approval.findFirst({
        where: { inwardFk: id, decision: ApprovalDecision.PENDING },
        orderBy: { requestedAt: "desc" },
      });
      if (approval) {
        await tx.approval.update({
          where: { id: approval.id },
          data: {
            decision: ApprovalDecision.REJECTED,
            decidedById: user.id,
            decidedAt: new Date(),
            comment,
          },
        });
      }
      await tx.stockInward.update({ where: { id }, data: { status: InwardStatus.DRAFT } });
    });

    await writeAuditLog({
      userId: user.id,
      action: "REJECT",
      entityType: "StockInward",
      entityId: id,
      newValues: { comment },
    });
    revalidatePath(`/stock/inward/${id}`);
    revalidatePath("/stock/inward");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

/** Transition APPROVED -> RECEIVED: posts the inward stock movement and, if this
 * inward was raised against a PO, reconciles received quantities on that PO. */
export async function receiveInwardAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_INWARD_EDIT");

    await prisma.$transaction(async (tx) => {
      const inward = await tx.stockInward.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });

      if (inward.status === InwardStatus.RECEIVED || inward.status === InwardStatus.CANCELLED) {
        throw new Error(`This inward is already ${inward.status.toLowerCase()} and cannot be processed again.`);
      }
      if (inward.status !== InwardStatus.APPROVED) {
        throw new Error("Only approved inwards can be marked as received.");
      }
      // The PO may have been cancelled since this inward was drafted. One another inward has
      // fully received still takes this delivery: it goes into stock, the PO counts none of it.
      if (inward.purchaseOrderId) {
        const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: inward.purchaseOrderId } });
        const receivable: POStatus[] = [POStatus.APPROVED, POStatus.PARTIALLY_RECEIVED, POStatus.RECEIVED];
        if (!receivable.includes(po.status)) {
          throw new Error(
            `Purchase order ${po.poNumber} is ${po.status.toLowerCase().replace(/_/g, " ")} and cannot be received against.`,
          );
        }
      }

      for (const item of inward.items) {
        // A line wasted in full has nothing left to put into stock.
        if (new Prisma.Decimal(item.quantity).lte(0)) continue;
        await applyStockMovement(tx, {
          itemId: item.itemId,
          warehouseId: inward.warehouseId,
          transactionType: "INWARD",
          quantity: item.quantity,
          referenceType: "StockInward",
          referenceId: inward.id,
          referenceNumber: inward.inwardNumber,
          userId: user.id,
        });
      }

      if (inward.purchaseOrderId) {
        // Anything delivered beyond what the PO line has left goes into stock but isn't counted on the PO.
        const counted = await receiveLinesAgainstPurchaseOrder(tx, { poId: inward.purchaseOrderId, lines: inward.items });
        for (const [index, item] of inward.items.entries()) {
          if (counted[index].isZero()) continue;
          await tx.stockInwardItem.update({ where: { id: item.id }, data: { poReceivedQty: counted[index] } });
        }
      }

      // Wastage typed on a draft only becomes real once the inward is received.
      await logInwardWastageChanges(tx, { inward, userId: user.id, before: [], after: inward.items });

      await tx.stockInward.update({ where: { id }, data: { status: InwardStatus.RECEIVED } });
    });

    await writeAuditLog({
      userId: user.id,
      action: "EDIT",
      entityType: "StockInward",
      entityId: id,
      newValues: { status: "RECEIVED" },
    });
    revalidatePath(`/stock/inward/${id}`);
    revalidatePath("/stock/inward");
    revalidatePath("/dashboard");
    revalidatePath("/wastage");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function cancelInwardAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_INWARD_EDIT");

    await prisma.$transaction(async (tx) => {
      const inward = await tx.stockInward.findUniqueOrThrow({ where: { id } });
      if (inward.status === InwardStatus.RECEIVED || inward.status === InwardStatus.CANCELLED) {
        throw new Error(`This inward is already ${inward.status.toLowerCase()} and cannot be cancelled.`);
      }
      await tx.stockInward.update({ where: { id }, data: { status: InwardStatus.CANCELLED } });
    });

    await writeAuditLog({
      userId: user.id,
      action: "EDIT",
      entityType: "StockInward",
      entityId: id,
      newValues: { status: "CANCELLED" },
    });
    revalidatePath(`/stock/inward/${id}`);
    revalidatePath("/stock/inward");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

/** Statuses that never posted stock, so the inward can be removed outright. */
/**
 * Permanently deletes an inward in any status, with everything it did undone:
 * - RECEIVED: the good stock it put into its warehouse is taken back out (an
 *   ADJUSTMENT_NEGATIVE ledger row, so the ledger keeps the trail), its PO receipts are
 *   given back, and its inward wastage log rows are removed. If some of that stock has
 *   already gone out, the delete is refused rather than letting the shelf go negative.
 * - Anything else never touched stock, so only the document itself goes.
 * A first delivery with follow-ups (…/B) can't go while they exist. Super Admins only.
 */
/** Takes a received inward's stock, PO receipts and wastage log back out (see deleteInwardAction). */
async function undoInwardReceipt(
  tx: Prisma.TransactionClient,
  inward: {
    id: string;
    inwardNumber: string;
    warehouseId: string;
    purchaseOrderId: string | null;
    userId: string;
    items: { itemId: string; quantity: Prisma.Decimal; poItemId: string | null; poReceivedQty: Prisma.Decimal; item: { name: string; sku: string } }[];
  },
) {
  for (const line of inward.items) {
    if (new Prisma.Decimal(line.quantity).lte(0)) continue;
    try {
      await applyStockMovement(tx, {
        itemId: line.itemId,
        warehouseId: inward.warehouseId,
        transactionType: "ADJUSTMENT_NEGATIVE",
        quantity: line.quantity,
        referenceType: "StockInward",
        referenceId: inward.id,
        referenceNumber: inward.inwardNumber,
        userId: inward.userId,
        reason: `Inward ${inward.inwardNumber} deleted`,
      });
    } catch (error) {
      if (error instanceof InsufficientStockError) {
        throw new Error(
          `Can't delete ${inward.inwardNumber}: part of its ${line.item.name} (${line.item.sku}) has already gone out of the warehouse. ${error.message}`,
        );
      }
      throw error;
    }
  }
  if (inward.purchaseOrderId) {
    await reverseReceiptFromPurchaseOrder(tx, {
      poId: inward.purchaseOrderId,
      receipts: inward.items
        .filter((line) => line.poItemId && new Prisma.Decimal(line.poReceivedQty).gt(0))
        .map((line) => ({ poItemId: line.poItemId as string, quantity: line.poReceivedQty })),
    });
  }
  // Only the inward-stage log rows; an old warehouse disposal moved stock of its own and stays.
  await tx.wastage.deleteMany({ where: { inwardId: inward.id, stage: WastageStage.INWARD } });
}

export async function deleteInwardAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_INWARD_ARCHIVE");
    if (user.roleName !== "Super Admin") throw new Error("Only administrators can delete inwards.");

    const { inward, storageKeys } = await prisma.$transaction(async (tx) => {
      const inward = await tx.stockInward.findUniqueOrThrow({
        where: { id },
        include: { attachments: { select: { id: true, storageKey: true } }, items: { include: { item: true } } },
      });
      const followUps = await tx.stockInward.count({ where: { parentInwardId: id } });
      if (followUps > 0) {
        throw new Error("This inward has later deliveries (…/B, /C) filed under it. Delete those first.");
      }
      if (inward.status === InwardStatus.RECEIVED) {
        await undoInwardReceipt(tx, { ...inward, userId: user.id });
      }
      const attachmentIds = inward.attachments.map((a) => a.id);
      await tx.documentAccessLog.deleteMany({ where: { attachmentId: { in: attachmentIds } } });
      await tx.attachment.deleteMany({ where: { id: { in: attachmentIds } } });
      await tx.approval.deleteMany({ where: { inwardFk: id } });
      // "Pending approval" alerts would otherwise link to a page that no longer exists.
      await tx.notification.deleteMany({ where: { entityType: "StockInward", entityId: id } });
      await tx.stockInward.delete({ where: { id } }); // line items cascade
      // Deleting the newest inward gives its number back, so numbering stays gap-free. Not for a
      // received one: its number stays on its ledger rows, so reusing it would mix two deliveries.
      if (inward.status !== InwardStatus.RECEIVED) {
        await releaseDocumentNumber(tx, "STOCK_INWARD", inward.inwardNumber);
      }
      return { inward, storageKeys: inward.attachments.map((a) => a.storageKey) };
    });

    // Files go after the commit; a failed file delete only leaves an orphan in the bucket.
    for (const key of storageKeys) {
      await deleteObject(key).catch((error) => console.error("Failed to delete inward attachment file:", key, error));
    }

    await writeAuditLog({
      userId: user.id,
      action: "ARCHIVE",
      entityType: "StockInward",
      entityId: id,
      oldValues: { inwardNumber: inward.inwardNumber, status: inward.status, deleted: true },
    });
    revalidatePath("/stock/inward");
    revalidatePath("/dashboard");
    revalidatePath("/wastage");
    revalidatePath("/inventory-ledger");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function uploadInwardAttachmentAction(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("STOCK_INWARD_EDIT");
    const inwardId = formData.get("inwardId");
    const file = formData.get("file");

    if (typeof inwardId !== "string" || !inwardId) {
      throw new Error("Missing inward reference.");
    }
    if (!(file instanceof File)) {
      throw new Error("No file was provided.");
    }
    validateUpload({ type: file.type, size: file.size });

    const buffer = Buffer.from(await file.arrayBuffer());
    const { storageKey } = await uploadObject({
      buffer,
      mimeType: file.type,
      entityType: "StockInward",
      originalFileName: file.name,
    });

    const attachment = await prisma.attachment.create({
      data: {
        fileName: file.name,
        storageKey,
        mimeType: file.type,
        sizeBytes: file.size,
        entityType: "StockInward",
        entityId: inwardId,
        inwardFk: inwardId,
        uploadedById: user.id,
      },
    });

    await writeAuditLog({
      userId: user.id,
      action: "CREATE",
      entityType: "Attachment",
      entityId: attachment.id,
      newValues: { inwardId, fileName: file.name },
    });
    revalidatePath(`/stock/inward/${inwardId}`);
    return { ok: true, data: { id: attachment.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function getInwardAttachmentUrlAction(
  attachmentId: string,
): Promise<ActionResult<{ url: string }>> {
  try {
    const user = await requirePermission("STOCK_INWARD_VIEW");
    const attachment = await prisma.attachment.findUniqueOrThrow({ where: { id: attachmentId } });
    const url = await getSignedDownloadUrl(attachment.storageKey);

    await prisma.documentAccessLog.create({
      data: { attachmentId, userId: user.id, action: "VIEW" },
    });
    await writeAuditLog({
      userId: user.id,
      action: "DOCUMENT_VIEW",
      entityType: "Attachment",
      entityId: attachmentId,
    });

    return { ok: true, data: { url } };
  } catch (error) {
    return actionError(error);
  }
}
