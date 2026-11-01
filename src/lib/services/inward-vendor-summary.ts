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
  /** Items to include; empty = every item. */
  itemIds?: string[];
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
  /** Names of the chosen items; empty when the report covers all items. */
  itemNames: string[];
  from: string;
  to: string;
  lines: VendorSummaryLine[];
  /** One row per item (and unit), so kg and pieces are never added together. */
  totals: VendorSummaryTotal[];
  /** Grand total per unit across all items in the report. */
  unitTotals: VendorSummaryUnitTotal[];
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

export type VendorSummaryUnitTotal = {
  unit: string;
  items: number;
  deliveries: number;
  delivered: number;
  wastage: number;
  received: number;
};

/**
 * Grand totals across items, one per unit (all KG together, all PCS together); different
 * units are never added up. `deliveries` counts distinct inwards that brought that unit.
 */
export function totalsByUnit(lines: readonly VendorSummaryLine[]): VendorSummaryUnitTotal[] {
  const map = new Map<string, VendorSummaryUnitTotal & { inwards: Set<string>; itemSet: Set<string> }>();
  for (const line of lines) {
    const row =
      map.get(line.unit) ??
      { unit: line.unit, items: 0, deliveries: 0, delivered: 0, wastage: 0, received: 0, inwards: new Set<string>(), itemSet: new Set<string>() };
    row.inwards.add(line.inwardId);
    row.itemSet.add(line.itemId);
    row.delivered = round3(row.delivered + line.delivered);
    row.wastage = round3(row.wastage + line.wastage);
    row.received = round3(row.received + line.received);
    map.set(line.unit, row);
  }
  return [...map.values()]
    .map(({ inwards, itemSet, ...row }) => ({ ...row, items: itemSet.size, deliveries: inwards.size }))
    .sort((a, b) => a.unit.localeCompare(b.unit));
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

  const itemIds = [...new Set(filters.itemIds ?? [])];
  const [supplier, items] = await Promise.all([
    prisma.supplier.findUnique({ where: { id: filters.supplierId }, select: { companyName: true } }),
    itemIds.length
      ? prisma.item.findMany({ where: { id: { in: itemIds } }, select: { name: true }, orderBy: { name: "asc" } })
      : [],
  ]);
  if (!supplier) return { ok: false, error: "That vendor was not found." };
  if (items.length !== itemIds.length) return { ok: false, error: "One of the chosen items was not found." };

  const where: Prisma.StockInwardItemWhereInput = {
    ...(itemIds.length ? { itemId: { in: itemIds } } : {}),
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
      itemNames: items.map((i) => i.name),
      from: filters.from as string,
      to: filters.to as string,
      lines,
      totals: totalsByItem(lines),
      unitTotals: totalsByUnit(lines),
      deliveries: new Set(lines.map((l) => l.inwardId)).size,
    },
  };
}

/** A file-name-safe piece: "Miller Group" → "Miller-Group". */
export function fileSafe(text: string): string {
  return text.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "report";
}

/** Reads the item choice from the URL: `items=a,b` (or the older single `itemId`). Empty = all. */
export function parseItemIds(items?: string | null, itemId?: string | null): string[] {
  const raw = items ?? itemId ?? "";
  return raw.split(",").map((id) => id.trim()).filter(Boolean);
}

/** How the item choice reads in headings: "All items", "Banana", "Banana, Leaves", "5 items". */
export function itemsLabel(names: readonly string[]): string {
  if (names.length === 0) return "All items";
  return names.length <= 3 ? names.join(", ") : `${names.length} items`;
}
