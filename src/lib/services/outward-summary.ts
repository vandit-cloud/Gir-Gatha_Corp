import { addDays, format } from "date-fns";
import { OutwardStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { checkRange } from "@/lib/services/inward-vendor-summary-range";

/**
 * Outward Summary: every ISSUED outward an item went out on over a chosen period
 * (at most one calendar month), grouped by item, optionally limited to chosen
 * billing addresses. Rejected Qty is left blank for the client to fill in by hand.
 */

/** Stands for "outwards with no billing address" in the address filter. */
export const NO_BILLING = "__none__";

export type OutwardSummaryFilters = {
  /** yyyy-MM-dd */
  from?: string;
  /** yyyy-MM-dd */
  to?: string;
  /** Billing addresses to include (exact saved text, or NO_BILLING); empty = all. */
  billing?: string[];
};

export type OutwardSummaryRow = {
  /** Unique within a section: one outward sending the item to two locations has two rows. */
  key: string;
  outwardId: string;
  outwardNumber: string;
  date: Date;
  /** "Location / Kitchen", either part may be missing. */
  locationKitchen: string;
  billingAddress: string | null;
  qty: number;
};

export type OutwardSummarySection = {
  itemId: string;
  itemName: string;
  itemCode: string;
  unit: string;
  rows: OutwardSummaryRow[];
  total: number;
};

export type OutwardSummary = {
  from: string;
  to: string;
  billing: string[];
  sections: OutwardSummarySection[];
  outwards: number;
};

/** Rounds away float drift (quantities are stored with 3 decimals). */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

type FlatLine = Omit<OutwardSummaryRow, "key"> & { itemId: string; itemName: string; itemCode: string; unit: string };

/**
 * One section per item and unit (kg and EA never added together), one row per outward and
 * location: two lines of the same item to the same place on one outward (e.g. two batches) are
 * added into a single row, while the same item sent to two locations keeps a row for each.
 * Lines must arrive sorted by date then outward number; sections come out sorted by item name.
 */
export function groupByItem(lines: readonly FlatLine[]): OutwardSummarySection[] {
  const sections = new Map<string, OutwardSummarySection & { byOutward: Map<string, OutwardSummaryRow> }>();
  for (const line of lines) {
    const key = `${line.itemId}|${line.unit}`;
    let section = sections.get(key);
    if (!section) {
      section = {
        itemId: line.itemId,
        itemName: line.itemName,
        itemCode: line.itemCode,
        unit: line.unit,
        rows: [],
        total: 0,
        byOutward: new Map(),
      };
      sections.set(key, section);
    }
    const rowKey = `${line.outwardId}|${line.locationKitchen.toLowerCase()}`;
    const existing = section.byOutward.get(rowKey);
    if (existing) {
      existing.qty = round3(existing.qty + line.qty);
    } else {
      const row: OutwardSummaryRow = {
        key: rowKey,
        outwardId: line.outwardId,
        outwardNumber: line.outwardNumber,
        date: line.date,
        locationKitchen: line.locationKitchen,
        billingAddress: line.billingAddress,
        qty: line.qty,
      };
      section.byOutward.set(rowKey, row);
      section.rows.push(row);
    }
    section.total = round3(section.total + line.qty);
  }
  return [...sections.values()]
    .map(({ itemId, itemName, itemCode, unit, rows, total }) => ({ itemId, itemName, itemCode, unit, rows, total }))
    .sort((a, b) => a.itemName.localeCompare(b.itemName) || a.unit.localeCompare(b.unit));
}

/** "Site A / Kitchen 1", "Site A", "Kitchen 1" or "". */
export function locationKitchen(location: string | null, kitchen: string | null): string {
  return [location?.trim(), kitchen?.trim()].filter(Boolean).join(" / ");
}

/** First line of a saved address (the bill-to name), for checkbox labels and headings. */
export function addressLabel(address: string): string {
  return address.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? address;
}

/** The billing addresses found on issued outwards, for the filter checkboxes. */
export async function getBillingAddressOptions(): Promise<{ value: string; label: string }[]> {
  const rows = await prisma.stockOutward.findMany({
    where: { status: OutwardStatus.ISSUED },
    distinct: ["billingAddress"],
    select: { billingAddress: true },
  });
  const options = rows
    .filter((r) => r.billingAddress?.trim())
    .map((r) => ({ value: r.billingAddress as string, label: addressLabel(r.billingAddress as string) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  if (rows.some((r) => !r.billingAddress?.trim())) {
    options.push({ value: NO_BILLING, label: "No billing address" });
  }
  return options;
}

/**
 * Issued outwards dated from..to (inclusive) for the chosen billing addresses (empty = all).
 * Shared by Outward Summary and Delivery Register. Outward dates are stored as UTC midnight
 * of the chosen day, so the period is matched in UTC to land on exactly those days.
 */
export function issuedOutwardsWhere(from: string, to: Date, billing: readonly string[]): Prisma.StockOutwardWhereInput {
  const addresses = billing.filter((b) => b !== NO_BILLING);
  return {
    status: OutwardStatus.ISSUED,
    date: {
      gte: new Date(`${from}T00:00:00.000Z`),
      lt: new Date(`${format(addDays(to, 1), "yyyy-MM-dd")}T00:00:00.000Z`),
    },
    ...(billing.length
      ? {
          OR: [
            ...(addresses.length ? [{ billingAddress: { in: addresses } }] : []),
            ...(billing.includes(NO_BILLING) ? [{ billingAddress: null }, { billingAddress: "" }] : []),
          ],
        }
      : {}),
  };
}

/**
 * Loads the summary, or returns a user-facing error. Outward dates are stored as UTC midnight
 * of the chosen day, so the period is matched in UTC to land on exactly those days.
 */
export async function getOutwardSummary(
  filters: OutwardSummaryFilters,
): Promise<{ ok: true; data: OutwardSummary } | { ok: false; error: string }> {
  const range = checkRange(filters.from, filters.to);
  if (!range.ok) return range;

  const billing = [...new Set(filters.billing ?? [])];

  const rows = await prisma.stockOutwardItem.findMany({
    where: { outward: issuedOutwardsWhere(filters.from as string, range.to, billing) },
    include: {
      item: { select: { name: true, itemCode: true } },
      outward: {
        select: { id: true, outwardNumber: true, date: true, kitchen: true, billingAddress: true },
      },
    },
    orderBy: [{ outward: { date: "asc" } }, { outward: { outwardNumber: "asc" } }, { id: "asc" }],
  });

  const lines: FlatLine[] = rows.map((r) => ({
    outwardId: r.outward.id,
    outwardNumber: r.outward.outwardNumber,
    date: r.outward.date,
    // Each line carries its own location; the kitchen is one per outward.
    locationKitchen: locationKitchen(r.location, r.outward.kitchen),
    billingAddress: r.outward.billingAddress?.trim() || null,
    qty: Number(r.requestedQty),
    itemId: r.itemId,
    itemName: r.item.name,
    itemCode: r.item.itemCode,
    unit: r.unit,
  }));

  return {
    ok: true,
    data: {
      from: filters.from as string,
      to: filters.to as string,
      billing,
      sections: groupByItem(lines),
      outwards: new Set(lines.map((l) => l.outwardId)).size,
    },
  };
}

/**
 * Reads the billing choice from the URL (`billing` repeated); empty = all. Values are kept
 * exactly as sent (not trimmed): they are matched against the stored address text as-is.
 */
export function parseBilling(values: readonly string[]): string[] {
  return values.filter((v) => v.trim() !== "");
}

/** How the billing choice reads in headings: "All billing addresses" or the bill-to names. */
export function billingLabel(billing: readonly string[]): string {
  if (billing.length === 0) return "All billing addresses";
  return billing.map((b) => (b === NO_BILLING ? "No billing address" : addressLabel(b))).join(", ");
}
