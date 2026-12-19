import { prisma } from "@/lib/prisma";
import { checkRange } from "@/lib/services/inward-vendor-summary-range";
import { addressLabel, issuedOutwardsWhere, locationKitchen } from "@/lib/services/outward-summary";
import { groupLinesByLocation } from "@/lib/outward-locations";

/**
 * Delivery Register: one row per location of each ISSUED outward over a chosen period (at most one calendar
 * month), optionally limited to chosen billing addresses. The Outward and Inward Officer /
 * Driver columns are left blank on purpose; the client fills them in by hand.
 */

export type DeliveryRegisterFilters = {
  /** yyyy-MM-dd */
  from?: string;
  /** yyyy-MM-dd */
  to?: string;
  /** Billing addresses to include (exact saved text, or NO_BILLING); empty = all. */
  billing?: string[];
};

export type DeliveryRegisterRow = {
  sr: number;
  /** Unique per row: an outward with two locations has two rows. */
  key: string;
  outwardId: string;
  outwardNumber: string;
  date: Date;
  /** Bill-to name (first line of the saved address), or "" when there is none. */
  billingName: string;
  /** Full saved address, for hover text and the wrapped Excel cell note. */
  billingAddress: string | null;
  /** "Location / Kitchen", either part may be missing. */
  locationKitchen: string;
};

export type DeliveryRegister = {
  from: string;
  to: string;
  billing: string[];
  rows: DeliveryRegisterRow[];
};

type RawOutward = {
  id: string;
  outwardNumber: string;
  date: Date;
  billingAddress: string | null;
  kitchen: string | null;
  /** The outward's lines in challan order; only their locations are needed. */
  items: { location: string | null }[];
};

/**
 * One row per location of each outward (same order and grouping as the challan print, lines
 * without a location last), numbered 1, 2, 3… across the register in the order given (date,
 * then outward number). An outward whose lines have no location gives one row.
 */
export function toRegisterRows(outwards: readonly RawOutward[]): DeliveryRegisterRow[] {
  const rows: DeliveryRegisterRow[] = [];
  for (const o of outwards) {
    const billing = o.billingAddress?.trim() || null;
    const groups = groupLinesByLocation(o.items);
    const locations = groups.length ? groups.map((g) => g.location) : [null];
    for (const location of locations) {
      rows.push({
        sr: rows.length + 1,
        key: `${o.id}|${location ?? ""}`,
        outwardId: o.id,
        outwardNumber: o.outwardNumber,
        date: o.date,
        billingName: billing ? addressLabel(billing) : "",
        billingAddress: billing,
        locationKitchen: locationKitchen(location, o.kitchen),
      });
    }
  }
  return rows;
}

/** Loads the register, or returns a user-facing error. */
export async function getDeliveryRegister(
  filters: DeliveryRegisterFilters,
): Promise<{ ok: true; data: DeliveryRegister } | { ok: false; error: string }> {
  const range = checkRange(filters.from, filters.to);
  if (!range.ok) return range;

  const billing = [...new Set(filters.billing ?? [])];
  const outwards = await prisma.stockOutward.findMany({
    where: issuedOutwardsWhere(filters.from as string, range.to, billing),
    select: {
      id: true,
      outwardNumber: true,
      date: true,
      billingAddress: true,
      kitchen: true,
      items: { select: { location: true }, orderBy: { id: "asc" } },
    },
    orderBy: [{ date: "asc" }, { outwardNumber: "asc" }],
  });

  return {
    ok: true,
    data: { from: filters.from as string, to: filters.to as string, billing, rows: toRegisterRows(outwards) },
  };
}
