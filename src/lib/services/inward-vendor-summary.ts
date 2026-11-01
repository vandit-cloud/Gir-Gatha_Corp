import { addDays, format } from "date-fns";
import { InwardStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { checkRange } from "@/lib/services/inward-vendor-summary-range";

export { checkRange, maxEndDate } from "@/lib/services/inward-vendor-summary-range";

/**
 * Vendor Summary: how much of each item a vendor delivered over a chosen period,
 * from RECEIVED inwards only (drafts and pending entries can still change).
 * The period is any start/end date, at most one calendar month long.
 */

export type VendorSummaryFilters = {
  supplierId?: string;
  itemId?: string;
  /** yyyy-MM-dd */
  from?: string;
  /** yyyy-MM-dd */
  to?: string;
};

export type VendorSummaryLine = {
  date: Date;
  inwardId: string;
  inwardNumber: string;
  poNumber: string | null;
  invoiceNumber: string | null;
  warehouse: string;
  itemId: string;
  itemName: string;
  itemCode: string;
  unit: string;
  /** What the vendor brought: received + wastage. */
  delivered: number;
  wastage: number;
  /** Good quantity that went into stock. */
  received: number;
};

export type VendorSummaryTotal = {
  itemId: string;
  itemName: string;
  unit: string;
  deliveries: number;
  delivered: number;
  wastage: number;
  received: number;
};

export type VendorSummary = {
  supplierName: string;
  itemName: string | null;
  from: string;
  to: string;
  lines: VendorSummaryLine[];
  /** One row per item (and unit), so kg and pieces are never added together. */
  totals: VendorSummaryTotal[];
  deliveries: number;
};

/** Rounds away float drift (quantities are stored with 3 decimals). */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Adds lines up per item and unit; `deliveries` counts distinct inwards that brought the item. */
export function totalsByItem(lines: readonly VendorSummaryLine[]): VendorSummaryTotal[] {
  const map = new Map<string, VendorSummaryTotal & { inwards: Set<string> }>();
  for (const line of lines) {
    const key = `${line.itemId}|${line.unit}`;
    const row =
      map.get(key) ??
      { itemId: line.itemId, itemName: line.itemName, unit: line.unit, deliveries: 0, delivered: 0, wastage: 0, received: 0, inwards: new Set<string>() };
    row.inwards.add(line.inwardId);
    row.delivered = round3(row.delivered + line.delivered);
    row.wastage = round3(row.wastage + line.wastage);
    row.received = round3(row.received + line.received);
    map.set(key, row);
  }
  return [...map.values()]
    .map(({ inwards, ...row }) => ({ ...row, deliveries: inwards.size }))
    .sort((a, b) => a.itemName.localeCompare(b.itemName));
}

/**
 * Loads the summary, or returns a user-facing error. Inward dates are stored as UTC midnight
 * of the chosen day, so the period is matched in UTC to land on exactly those days.
 */
export async function getVendorSummary(
  filters: VendorSummaryFilters,
): Promise<{ ok: true; data: VendorSummary } | { ok: false; error: string }> {
  if (!filters.supplierId) return { ok: false, error: "Pick a vendor." };
  const range = checkRange(filters.from, filters.to);
  if (!range.ok) return range;

  const [supplier, item] = await Promise.all([
    prisma.supplier.findUnique({ where: { id: filters.supplierId }, select: { companyName: true } }),
    filters.itemId ? prisma.item.findUnique({ where: { id: filters.itemId }, select: { name: true } }) : null,
  ]);
  if (!supplier) return { ok: false, error: "That vendor was not found." };
  if (filters.itemId && !item) return { ok: false, error: "That item was not found." };

  const where: Prisma.StockInwardItemWhereInput = {
    ...(filters.itemId ? { itemId: filters.itemId } : {}),
    inward: {
      supplierId: filters.supplierId,
      status: InwardStatus.RECEIVED,
      date: {
        gte: new Date(`${filters.from}T00:00:00.000Z`),
        lt: new Date(`${format(addDays(range.to, 1), "yyyy-MM-dd")}T00:00:00.000Z`),
      },
    },
  };
  const rows = await prisma.stockInwardItem.findMany({
    where,
    include: {
      item: { select: { name: true, itemCode: true } },
      inward: {
        select: {
          id: true,
          date: true,
          inwardNumber: true,
          invoiceNumber: true,
          purchaseOrder: { select: { poNumber: true } },
          warehouse: { select: { name: true } },
        },
      },
    },
    orderBy: [{ inward: { date: "asc" } }, { inward: { inwardNumber: "asc" } }, { id: "asc" }],
  });

  const lines: VendorSummaryLine[] = rows.map((r) => {
    const received = Number(r.quantity);
    const wastage = Number(r.wastageQty);
    return {
      date: r.inward.date,
      inwardId: r.inward.id,
      inwardNumber: r.inward.inwardNumber,
      poNumber: r.inward.purchaseOrder?.poNumber ?? null,
      invoiceNumber: r.inward.invoiceNumber,
      warehouse: r.inward.warehouse.name,
      itemId: r.itemId,
      itemName: r.item.name,
      itemCode: r.item.itemCode,
      unit: r.unit,
      delivered: round3(received + wastage),
      wastage,
      received,
    };
  });

  return {
    ok: true,
    data: {
      supplierName: supplier.companyName,
      itemName: item?.name ?? null,
      from: filters.from as string,
      to: filters.to as string,
      lines,
      totals: totalsByItem(lines),
      deliveries: new Set(lines.map((l) => l.inwardId)).size,
    },
  };
}

/** A file-name-safe piece: "Miller Group" → "Miller-Group". */
export function fileSafe(text: string): string {
  return text.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "report";
}
