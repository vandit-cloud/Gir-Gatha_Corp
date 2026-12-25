"use server";

import { Prisma, OutwardStatus, ApprovalDecision } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/auth/guard";
import { writeAuditLog } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import { nextDocumentNumber, releaseDocumentNumber } from "@/lib/numbering";
import { applyStockMovement } from "@/lib/services/inventory";
import { assertOutwardQtyAvailable } from "@/lib/services/stock-reservation";
import { repostDocumentStock, EDIT_REVERSAL_TYPE } from "@/lib/services/document-stock";
import { assertSeparateApprover } from "@/lib/services/approval-policy";
import { notifyRoleByName } from "@/lib/services/notifications";
import { validateUpload, uploadObject, getSignedDownloadUrl, deleteObject } from "@/lib/storage";
import type { ActionResult } from "@/lib/validators/common";
import { actionError } from "@/lib/validators/common";
import {
  createOutwardSchema,
  updateOutwardSchema,
  deliveryAddressSchema,
  type CreateOutwardInput,
  type BulkOutwardOperation,
  type BulkOutwardResult,
  type BulkStep,
} from "@/lib/validators/stock-outward";
import { normalizeAddress } from "@/lib/delivery-address";
import { getOutwardOrderId } from "@/lib/services/outward-order-id";
import { locationSummary, normalizeLocation } from "@/lib/outward-locations";

const TERMINAL_STATUSES: OutwardStatus[] = [
  OutwardStatus.ISSUED,
  OutwardStatus.CANCELLED,
  OutwardStatus.REJECTED,
];

/**
 * Statuses an outward can still be edited in. Editing an ISSUED outward also corrects
 * the stock it already deducted (see updateOutwardAction).
 */
const EDITABLE_OUTWARD_STATUSES: OutwardStatus[] = [OutwardStatus.DRAFT, OutwardStatus.APPROVED, OutwardStatus.ISSUED];

/**
 * Loads the requested items with `currentStock` set to their balance in the given
 * warehouse — an outward can only issue stock held where it is issued from.
 */
async function loadItemsWithWarehouseStock(tx: Prisma.TransactionClient, itemIds: string[], warehouseId: string) {
  const items = await tx.item.findMany({
    where: { id: { in: itemIds } },
    include: { warehouseStocks: { where: { warehouseId }, select: { quantity: true } } },
  });
  return new Map(
    items.map(({ warehouseStocks, ...item }) => [
      item.id,
      { ...item, currentStock: new Prisma.Decimal(warehouseStocks[0]?.quantity ?? 0) },
    ]),
  );
}

/** Delivery-challan header fields, shared by create and update. Empty inputs are stored as null. */
function challanFields(data: CreateOutwardInput) {
  return {
    billingAddress: data.billingAddress?.trim() || null,
    sealNumber: data.sealNumber || null,
    // Summary of the line locations, for lists and search; each line keeps its own.
    location: locationSummary(data.items),
    kitchen: normalizeLocation(data.kitchen),
    crates: data.crates ?? null,
    setTemp: data.setTemp || null,
    displayTemp: data.displayTemp || null,
    departureTemp: data.departureTemp || null,
    showSummary: data.showSummary ?? true,
  };
}

/**
 * Adds every line location not yet in the saved list, so it can be picked next time, and returns
 * the lines with each location in one spelling: the saved one if it exists ("r&r" becomes "R&R"),
 * otherwise as first written on this outward. Reports then never show two spellings of one place.
 */
async function rememberLocations<T extends { location?: string }>(tx: Prisma.TransactionClient, lines: T[]) {
  const known = await tx.savedLocation.findMany({ select: { name: true } });
  const spelling = new Map(known.map((k) => [k.name.toLowerCase(), k.name]));
  const fresh: string[] = [];
  for (const line of lines) {
    const name = normalizeLocation(line.location);
    if (name && !spelling.has(name.toLowerCase())) {
      spelling.set(name.toLowerCase(), name);
      fresh.push(name);
    }
  }
  if (fresh.length) await tx.savedLocation.createMany({ data: fresh.map((name) => ({ name })), skipDuplicates: true });
  return lines.map((line) => {
    const name = normalizeLocation(line.location);
    return { ...line, location: name ? spelling.get(name.toLowerCase())! : undefined };
  });
}

/**
 * Adds a new kitchen to the saved list and returns the name in its saved spelling, matched
 * without regard to case ("food zone" becomes "FOOD ZONE").
 */
async function rememberKitchen(tx: Prisma.TransactionClient, kitchen: string | undefined) {
  const name = normalizeLocation(kitchen);
  if (!name) return undefined;
  const known = await tx.savedKitchen.findMany({ select: { name: true } });
  const saved = known.find((k) => k.name.toLowerCase() === name.toLowerCase());
  if (saved) return saved.name;
  await tx.savedKitchen.createMany({ data: [{ name }], skipDuplicates: true });
  return name;
}

/**
 * Removes one kitchen from the saved list (Super Admins only). Outwards keep their own copy
 * of the kitchen text, so past challans and reports are unaffected.
 */
export async function deleteSavedKitchenAction(id: string): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_CREATE");
    if (user.roleName !== "Super Admin") throw new Error("Only administrators can remove saved kitchens.");
    const existing = await prisma.savedKitchen.findUnique({ where: { id } });
    if (!existing) throw new Error("This kitchen was already removed.");
    await prisma.savedKitchen.delete({ where: { id } });
    await writeAuditLog({
      userId: user.id,
      action: "ARCHIVE",
      entityType: "SavedKitchen",
      entityId: id,
      oldValues: { name: existing.name },
    });
    return { ok: true, data: { id } };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Removes one location from the saved list (Super Admins only). Outwards keep their own copy
 * of the location text, so past challans and reports are unaffected.
 */
export async function deleteSavedLocationAction(id: string): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_CREATE");
    if (user.roleName !== "Super Admin") throw new Error("Only administrators can remove saved locations.");
    const existing = await prisma.savedLocation.findUnique({ where: { id } });
    if (!existing) throw new Error("This location was already removed.");
    await prisma.savedLocation.delete({ where: { id } });
    await writeAuditLog({
      userId: user.id,
      action: "ARCHIVE",
      entityType: "SavedLocation",
      entityId: id,
      oldValues: { name: existing.name },
    });
    return { ok: true, data: { id } };
  } catch (error) {
    return actionError(error);
  }
}

/** Adds an address to the shared saved list (or returns the existing one if it is already there). */
export async function saveDeliveryAddressAction(
  input: unknown,
): Promise<ActionResult<{ id: string; address: string }>> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_CREATE");
    const address = normalizeAddress(deliveryAddressSchema.parse(input).address);
    const saved = await prisma.deliveryAddress.upsert({
      where: { address },
      create: { address },
      update: {},
    });
    await writeAuditLog({
      userId: user.id,
      action: "CREATE",
      entityType: "DeliveryAddress",
      entityId: saved.id,
      newValues: { address },
    });
    return { ok: true, data: { id: saved.id, address: saved.address } };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Removes one address from the shared saved list (Super Admins only). Outwards keep their
 * own copy of the address text, so past challans and reports are unaffected.
 */
export async function deleteSavedAddressAction(id: string): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_CREATE");
    if (user.roleName !== "Super Admin") throw new Error("Only administrators can remove saved addresses.");
    const existing = await prisma.deliveryAddress.findUnique({ where: { id } });
    if (!existing) throw new Error("This address was already removed.");
    await prisma.deliveryAddress.delete({ where: { id } });
    await writeAuditLog({
      userId: user.id,
      action: "ARCHIVE",
      entityType: "DeliveryAddress",
      entityId: id,
      oldValues: { address: existing.address },
    });
    return { ok: true, data: { id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function createOutwardAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_CREATE");
    const data = createOutwardSchema.parse(input);

    const created = await prisma.$transaction(async (tx) => {
      // Free stock = warehouse balance minus what other pending/approved outwards already claim.
      await assertOutwardQtyAvailable(tx, {
        warehouseId: data.warehouseId,
        lines: data.items.map((line) => ({ itemId: line.itemId, quantity: line.requestedQty })),
      });
      const itemMap = await loadItemsWithWarehouseStock(tx, data.items.map((i) => i.itemId), data.warehouseId);
      if (data.items.some((line) => !itemMap.has(line.itemId))) {
        throw new Error("One of the selected items no longer exists.");
      }

      data.items = await rememberLocations(tx, data.items);
      data.kitchen = await rememberKitchen(tx, data.kitchen);
      const outwardNumber = await nextDocumentNumber(tx, "STOCK_OUTWARD");
      return tx.stockOutward.create({
        data: {
          outwardNumber,
          // Fixed customer order number from Settings; not typed on the form.
          orderReference: await getOutwardOrderId(tx),
          date: new Date(data.date),
          department: data.department || null,
          project: data.project || null,
          requestedById: user.id,
          warehouseId: data.warehouseId,
          vehicleId: data.vehicleId || null,
          driverId: data.driverId || null,
          destination: data.destination || null,
          deliveryAddress: data.deliveryAddress?.trim() || null,
          ...challanFields(data),
          receiver: data.receiver || null,
          purpose: data.purpose || null,
          remarks: data.remarks || null,
          status: OutwardStatus.DRAFT,
          items: {
            create: data.items.map((line) => ({
              itemId: line.itemId,
              availableQtySnapshot: new Prisma.Decimal(itemMap.get(line.itemId)!.currentStock),
              requestedQty: new Prisma.Decimal(line.requestedQty),
              unit: line.unit,
              batchNumber: line.batchNumber || null,
              serialNumber: line.serialNumber || null,
              crates: line.crates ?? null,
              location: normalizeLocation(line.location),
            })),
          },
        },
      });
    });

    await writeAuditLog({
      userId: user.id,
      action: "CREATE",
      entityType: "StockOutward",
      entityId: created.id,
      newValues: data,
    });
    revalidatePath("/stock/outward");
    return { ok: true, data: { id: created.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function updateOutwardAction(
  id: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_EDIT");
    const data = updateOutwardSchema.parse(input);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.stockOutward.findUniqueOrThrow({ where: { id }, include: { items: true } });
      if (!EDITABLE_OUTWARD_STATUSES.includes(existing.status)) {
        throw new Error("Only draft, approved or issued outward requests can be edited.");
      }
      const issued = existing.status === OutwardStatus.ISSUED;

      // An issued outward no longer reserves stock; its correction is checked against
      // the real balance when it is reposted below.
      if (!issued) {
        // Free stock = warehouse balance minus what other pending/approved outwards already claim.
        await assertOutwardQtyAvailable(tx, {
          warehouseId: data.warehouseId,
          lines: data.items.map((line) => ({ itemId: line.itemId, quantity: line.requestedQty })),
          excludeOutwardId: id,
        });
      }
      const itemMap = await loadItemsWithWarehouseStock(tx, data.items.map((i) => i.itemId), data.warehouseId);
      if (data.items.some((line) => !itemMap.has(line.itemId))) {
        throw new Error("One of the selected items no longer exists.");
      }

      data.items = await rememberLocations(tx, data.items);
      data.kitchen = await rememberKitchen(tx, data.kitchen);
      await tx.stockOutwardItem.deleteMany({ where: { outwardId: id } });
      await tx.stockOutward.update({
        where: { id },
        data: {
          date: new Date(data.date),
          department: data.department || null,
          project: data.project || null,
          warehouseId: data.warehouseId,
          vehicleId: data.vehicleId || null,
          driverId: data.driverId || null,
          destination: data.destination || null,
          deliveryAddress: data.deliveryAddress?.trim() || null,
          ...challanFields(data),
          // A saved outward keeps the Order ID it was made with; only a blank one is filled in.
          ...(existing.orderReference?.trim() ? {} : { orderReference: await getOutwardOrderId(tx) }),
          receiver: data.receiver || null,
          purpose: data.purpose || null,
          remarks: data.remarks || null,
          items: {
            create: data.items.map((line) => ({
              itemId: line.itemId,
              availableQtySnapshot: new Prisma.Decimal(itemMap.get(line.itemId)!.currentStock),
              requestedQty: new Prisma.Decimal(line.requestedQty),
              unit: line.unit,
              batchNumber: line.batchNumber || null,
              serialNumber: line.serialNumber || null,
              crates: line.crates ?? null,
              location: normalizeLocation(line.location),
            })),
          },
        },
      });

      if (issued) {
        // Throws InsufficientStockError if the warehouse can't cover a raised quantity.
        await repostDocumentStock(tx, {
          referenceType: "StockOutward",
          referenceId: id,
          referenceNumber: existing.outwardNumber,
          userId: user.id,
          oldLines: existing.items.map((line) => ({ itemId: line.itemId, warehouseId: existing.warehouseId, quantity: line.requestedQty })),
          newLines: data.items.map((line) => ({ itemId: line.itemId, warehouseId: data.warehouseId, quantity: line.requestedQty })),
        });
      }
    });

    await writeAuditLog({
      userId: user.id,
      action: "EDIT",
      entityType: "StockOutward",
      entityId: id,
      newValues: data,
    });
    revalidatePath(`/stock/outward/${id}`);
    revalidatePath("/stock/outward");
    revalidatePath("/dashboard");
    return { ok: true, data: { id } };
  } catch (error) {
    return actionError(error);
  }
}

/*
 * The database work of each status step, run inside the caller's transaction. The single
 * buttons on the outward page and the bulk actions on the list both use these, so the
 * status, stock and approver rules live in one place.
 */

/** DRAFT -> PENDING_APPROVAL. */
async function submitOutwardInTx(tx: Prisma.TransactionClient, userId: string, id: string) {
  const existing = await tx.stockOutward.findUniqueOrThrow({ where: { id }, include: { items: true } });
  if (existing.status !== OutwardStatus.DRAFT) {
    throw new Error("Only draft outward requests can be submitted for approval.");
  }
  // Submitting turns the draft into a claim on stock, so it must still fit what is free.
  await assertOutwardQtyAvailable(tx, {
    warehouseId: existing.warehouseId,
    lines: existing.items.map((line) => ({ itemId: line.itemId, quantity: line.requestedQty })),
    excludeOutwardId: id,
  });
  const updated = await tx.stockOutward.update({
    where: { id },
    data: { status: OutwardStatus.PENDING_APPROVAL },
  });
  await tx.approval.create({
    data: {
      entityType: "StockOutward",
      entityId: id,
      outwardFk: id,
      requestedById: userId,
    },
  });
  return updated;
}

/** PENDING_APPROVAL -> APPROVED. */
async function approveOutwardInTx(tx: Prisma.TransactionClient, userId: string, id: string, comment?: string) {
  const existing = await tx.stockOutward.findUniqueOrThrow({ where: { id }, include: { items: true } });
  if (existing.status !== OutwardStatus.PENDING_APPROVAL) {
    throw new Error("Only outward requests pending approval can be approved.");
  }
  const approval = await tx.approval.findFirst({
    where: { outwardFk: id, decision: ApprovalDecision.PENDING },
    orderBy: { requestedAt: "desc" },
  });
  await assertSeparateApprover(tx, userId, [existing.requestedById, approval?.requestedById]);
  // Other approved/pending outwards may have claimed the stock since this one was requested.
  await assertOutwardQtyAvailable(tx, {
    warehouseId: existing.warehouseId,
    lines: existing.items.map((line) => ({ itemId: line.itemId, quantity: line.requestedQty })),
    excludeOutwardId: id,
  });
  if (approval) {
    await tx.approval.update({
      where: { id: approval.id },
      data: {
        decision: ApprovalDecision.APPROVED,
        decidedById: userId,
        decidedAt: new Date(),
        comment: comment || null,
      },
    });
  }
  await tx.stockOutward.update({
    where: { id },
    data: { status: OutwardStatus.APPROVED, approvedById: userId },
  });
}

/** APPROVED -> ISSUED: the only point stock is actually decremented. */
async function issueOutwardInTx(tx: Prisma.TransactionClient, userId: string, id: string) {
  const outward = await tx.stockOutward.findUniqueOrThrow({
    where: { id },
    include: { items: true },
  });

  if (TERMINAL_STATUSES.includes(outward.status)) {
    throw new Error(`This outward request is already ${outward.status.toLowerCase()} and cannot be processed again.`);
  }
  if (outward.status !== OutwardStatus.APPROVED) {
    throw new Error("Only approved outward requests can be issued.");
  }

  for (const item of outward.items) {
    // Lets InsufficientStockError surface as-is if stock has since become insufficient.
    await applyStockMovement(tx, {
      itemId: item.itemId,
      warehouseId: outward.warehouseId,
      transactionType: "OUTWARD",
      quantity: item.requestedQty,
      referenceType: "StockOutward",
      referenceId: outward.id,
      referenceNumber: outward.outwardNumber,
      userId,
    });
  }

  await tx.stockOutward.update({ where: { id }, data: { status: OutwardStatus.ISSUED } });
}

export async function submitOutwardForApprovalAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_EDIT");

    const outward = await prisma.$transaction((tx) => submitOutwardInTx(tx, user.id, id));

    await writeAuditLog({
      userId: user.id,
      action: "EDIT",
      entityType: "StockOutward",
      entityId: id,
      newValues: { status: "PENDING_APPROVAL" },
    });
    await notifyRoleByName("Store Manager", {
      type: "PENDING_APPROVAL",
      title: "Stock Outward pending approval",
      message: `Outward ${outward.outwardNumber} is awaiting approval.`,
      entityType: "StockOutward",
      entityId: id,
    });
    revalidatePath(`/stock/outward/${id}`);
    revalidatePath("/stock/outward");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function approveOutwardAction(id: string, comment?: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_APPROVE");

    await prisma.$transaction((tx) => approveOutwardInTx(tx, user.id, id, comment));

    await writeAuditLog({ userId: user.id, action: "APPROVE", entityType: "StockOutward", entityId: id });
    revalidatePath(`/stock/outward/${id}`);
    revalidatePath("/stock/outward");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function rejectOutwardAction(id: string, comment: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_APPROVE");

    await prisma.$transaction(async (tx) => {
      const existing = await tx.stockOutward.findUniqueOrThrow({ where: { id } });
      if (existing.status !== OutwardStatus.PENDING_APPROVAL) {
        throw new Error("Only outward requests pending approval can be rejected.");
      }
      const approval = await tx.approval.findFirst({
        where: { outwardFk: id, decision: ApprovalDecision.PENDING },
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
      await tx.stockOutward.update({
        where: { id },
        data: { status: OutwardStatus.REJECTED, approvedById: user.id },
      });
    });

    await writeAuditLog({
      userId: user.id,
      action: "REJECT",
      entityType: "StockOutward",
      entityId: id,
      newValues: { comment },
    });
    revalidatePath(`/stock/outward/${id}`);
    revalidatePath("/stock/outward");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

/** Transition APPROVED -> ISSUED: the only point stock is actually decremented. */
export async function issueOutwardAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_EDIT");

    await prisma.$transaction((tx) => issueOutwardInTx(tx, user.id, id));

    await writeAuditLog({
      userId: user.id,
      action: "EDIT",
      entityType: "StockOutward",
      entityId: id,
      newValues: { status: "ISSUED" },
    });
    revalidatePath(`/stock/outward/${id}`);
    revalidatePath("/stock/outward");
    revalidatePath("/dashboard");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

/** Steps each bulk operation runs, by the outward's current status. Missing = not eligible. */
const BULK_STEPS: Record<BulkOutwardOperation, Partial<Record<OutwardStatus, BulkStep[]>>> = {
  submit: { DRAFT: ["submit"] },
  approve: { PENDING_APPROVAL: ["approve"] },
  issue: { APPROVED: ["issue"] },
  approveAndIssue: {
    DRAFT: ["submit", "approve", "issue"],
    PENDING_APPROVAL: ["approve", "issue"],
    APPROVED: ["issue"],
  },
};

const BULK_NEEDS: Record<BulkOutwardOperation, string> = {
  submit: "only drafts can be submitted",
  approve: "only outwards pending approval can be approved",
  issue: "only approved outwards can be issued",
  approveAndIssue: "only draft, pending or approved outwards can be issued",
};

const bulkOutwardSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, "Select at least one outward.").max(100, "Select at most 100 outwards at a time."),
  operation: z.enum(["submit", "approve", "issue", "approveAndIssue"]),
});

/**
 * Super Admin only: runs one status step (or, for approveAndIssue, every remaining step up to
 * ISSUED) on many outwards. Outwards are handled one at a time, oldest number first, each in
 * its own transaction: one that fails (wrong status, not enough stock, approver rule) is
 * reported and left exactly as it was, and the rest still go through.
 */
export async function bulkOutwardAction(
  ids: string[],
  operation: BulkOutwardOperation,
): Promise<ActionResult<BulkOutwardResult>> {
  try {
    const user = await requireUser();
    if (user.roleName !== "Super Admin") throw new Error("Only administrators can use bulk actions.");
    const input = bulkOutwardSchema.parse({ ids, operation });

    const outwards = await prisma.stockOutward.findMany({
      where: { id: { in: [...new Set(input.ids)] } },
      select: { id: true, outwardNumber: true, status: true },
      orderBy: { outwardNumber: "asc" },
    });

    const result: BulkOutwardResult = { done: [], failed: [] };
    let submittedOnly = 0;

    for (const outward of outwards) {
      const steps = BULK_STEPS[input.operation][outward.status];
      if (!steps) {
        result.failed.push({
          outwardNumber: outward.outwardNumber,
          reason: `It is ${outward.status.replace(/_/g, " ").toLowerCase()}; ${BULK_NEEDS[input.operation]}.`,
        });
        continue;
      }

      try {
        await prisma.$transaction(async (tx) => {
          for (const step of steps) {
            if (step === "submit") await submitOutwardInTx(tx, user.id, outward.id);
            else if (step === "approve") await approveOutwardInTx(tx, user.id, outward.id);
            else await issueOutwardInTx(tx, user.id, outward.id);
          }
        });
      } catch (error) {
        const failure = actionError(error);
        result.failed.push({ outwardNumber: outward.outwardNumber, reason: failure.ok ? "" : failure.error });
        continue;
      }

      result.done.push(outward.outwardNumber);
      if (steps.length === 1 && steps[0] === "submit") submittedOnly++;
      for (const step of steps) {
        await writeAuditLog({
          userId: user.id,
          action: step === "approve" ? "APPROVE" : "EDIT",
          entityType: "StockOutward",
          entityId: outward.id,
          newValues: {
            ...(step === "submit" ? { status: "PENDING_APPROVAL" } : step === "issue" ? { status: "ISSUED" } : {}),
            bulk: true,
          },
        });
      }
    }

    // One notice for the whole batch instead of one per outward.
    if (submittedOnly > 0) {
      await notifyRoleByName("Store Manager", {
        type: "PENDING_APPROVAL",
        title: "Stock Outwards pending approval",
        message: `${submittedOnly} outward request${submittedOnly === 1 ? " is" : "s are"} awaiting approval.`,
        entityType: "StockOutward",
      });
    }

    revalidatePath("/stock/outward");
    revalidatePath("/dashboard");
    return { ok: true, data: result };
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Cancels an outward but keeps the entry (status CANCELLED, with when / who / optional reason).
 * Draft, pending and approved outwards never moved stock, so only the status changes.
 * An ISSUED outward (Super Admin only) also has its stock put back: one ADJUSTMENT_POSITIVE
 * row per line, referenced to this outward, so outward totals in reports drop it too
 * (see outwardSign) and the ledger keeps both the original issue and the return.
 */
export async function cancelOutwardAction(id: string, reason?: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_EDIT");
    const cancelReason = reason?.trim().slice(0, 500) || null;

    const outward = await prisma.$transaction(async (tx) => {
      const outward = await tx.stockOutward.findUniqueOrThrow({ where: { id }, include: { items: true } });
      if (outward.status === OutwardStatus.CANCELLED || outward.status === OutwardStatus.REJECTED) {
        throw new Error(`This outward request is already ${outward.status.toLowerCase()} and cannot be cancelled.`);
      }
      const wasIssued = outward.status === OutwardStatus.ISSUED;
      if (wasIssued) {
        if (user.roleName !== "Super Admin") throw new Error("Only administrators can cancel an issued outward.");
        for (const line of outward.items) {
          if (new Prisma.Decimal(line.requestedQty).lte(0)) continue;
          await applyStockMovement(tx, {
            itemId: line.itemId,
            warehouseId: outward.warehouseId,
            transactionType: EDIT_REVERSAL_TYPE.StockOutward,
            quantity: line.requestedQty,
            referenceType: "StockOutward",
            referenceId: outward.id,
            referenceNumber: outward.outwardNumber,
            userId: user.id,
            reason: `Cancellation of ${outward.outwardNumber}`,
          });
        }
      }
      await tx.stockOutward.update({
        where: { id },
        data: {
          status: OutwardStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledById: user.id,
          cancelReason,
          cancelReturnedStock: wasIssued,
        },
      });
      return { ...outward, wasIssued };
    });

    await writeAuditLog({
      userId: user.id,
      action: "EDIT",
      entityType: "StockOutward",
      entityId: id,
      oldValues: { status: outward.status },
      newValues: { status: "CANCELLED", reason: cancelReason, stockReturned: outward.wasIssued },
    });
    revalidatePath(`/stock/outward/${id}`);
    revalidatePath("/stock/outward");
    revalidatePath("/dashboard");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

/** Statuses that never posted stock, so the outward can be removed outright. */
const DELETABLE_OUTWARD_STATUSES: OutwardStatus[] = [
  OutwardStatus.DRAFT,
  OutwardStatus.PENDING_APPROVAL,
  OutwardStatus.REJECTED,
  OutwardStatus.CANCELLED,
];

/**
 * Permanently deletes an outward that never issued stock. APPROVED must be
 * cancelled first; ISSUED needs a stock adjustment. Restricted to Super Admins.
 */
export async function deleteOutwardAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_ARCHIVE");
    if (user.roleName !== "Super Admin") throw new Error("Only administrators can delete outwards.");

    const { outward, storageKeys } = await prisma.$transaction(async (tx) => {
      const outward = await tx.stockOutward.findUniqueOrThrow({
        where: { id },
        include: { attachments: { select: { id: true, storageKey: true } } },
      });
      if (!DELETABLE_OUTWARD_STATUSES.includes(outward.status)) {
        throw new Error(
          outward.status === OutwardStatus.ISSUED
            ? "Issued outwards cannot be deleted — use a stock adjustment to correct stock."
            : "Approved outwards must be cancelled before they can be deleted.",
        );
      }
      if (outward.cancelReturnedStock) {
        // Its issue and return are both in the stock ledger; the entry stays as their record.
        throw new Error("This outward was issued before it was cancelled, so it is kept as a record and cannot be deleted.");
      }
      const attachmentIds = outward.attachments.map((a) => a.id);
      await tx.documentAccessLog.deleteMany({ where: { attachmentId: { in: attachmentIds } } });
      await tx.attachment.deleteMany({ where: { id: { in: attachmentIds } } });
      await tx.approval.deleteMany({ where: { outwardFk: id } });
      // "Pending approval" alerts would otherwise link to a page that no longer exists.
      await tx.notification.deleteMany({ where: { entityType: "StockOutward", entityId: id } });
      await tx.stockOutward.delete({ where: { id } }); // line items cascade
      // Deleting the newest outward gives its number back, so numbering stays gap-free.
      await releaseDocumentNumber(tx, "STOCK_OUTWARD", outward.outwardNumber);
      return { outward, storageKeys: outward.attachments.map((a) => a.storageKey) };
    });

    // Files go after the commit; a failed file delete only leaves an orphan in the bucket.
    for (const key of storageKeys) {
      await deleteObject(key).catch((error) => console.error("Failed to delete outward attachment file:", key, error));
    }

    await writeAuditLog({
      userId: user.id,
      action: "ARCHIVE",
      entityType: "StockOutward",
      entityId: id,
      oldValues: { outwardNumber: outward.outwardNumber, status: outward.status, deleted: true },
    });
    revalidatePath("/stock/outward");
    revalidatePath("/dashboard");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function uploadOutwardAttachmentAction(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_EDIT");
    const outwardId = formData.get("outwardId");
    const file = formData.get("file");

    if (typeof outwardId !== "string" || !outwardId) {
      throw new Error("Missing outward reference.");
    }
    if (!(file instanceof File)) {
      throw new Error("No file was provided.");
    }
    validateUpload({ type: file.type, size: file.size });

    const buffer = Buffer.from(await file.arrayBuffer());
    const { storageKey } = await uploadObject({
      buffer,
      mimeType: file.type,
      entityType: "StockOutward",
      originalFileName: file.name,
    });

    const attachment = await prisma.attachment.create({
      data: {
        fileName: file.name,
        storageKey,
        mimeType: file.type,
        sizeBytes: file.size,
        entityType: "StockOutward",
        entityId: outwardId,
        outwardFk: outwardId,
        uploadedById: user.id,
      },
    });

    await writeAuditLog({
      userId: user.id,
      action: "CREATE",
      entityType: "Attachment",
      entityId: attachment.id,
      newValues: { outwardId, fileName: file.name },
    });
    revalidatePath(`/stock/outward/${outwardId}`);
    return { ok: true, data: { id: attachment.id } };
  } catch (error) {
    return actionError(error);
  }
}

export async function getOutwardAttachmentUrlAction(
  attachmentId: string,
): Promise<ActionResult<{ url: string }>> {
  try {
    const user = await requirePermission("STOCK_OUTWARD_VIEW");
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
