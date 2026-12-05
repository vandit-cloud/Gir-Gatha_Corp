import { prisma } from "@/lib/prisma";
import { checkRange } from "@/lib/services/inward-vendor-summary-range";
import { addressLabel, issuedOutwardsWhere, locationKitchen } from "@/lib/services/outward-summary";

/**
 * Delivery Register: one row per ISSUED outward over a chosen period (at most one calendar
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
  location: string | null;
  kitchen: string | null;
};

/** Numbers the rows 1, 2, 3… in the order given (date, then outward number). */
export function toRegisterRows(outwards: readonly RawOutward[]): DeliveryRegisterRow[] {
  return outwards.map((o, i) => {
    const billing = o.billingAddress?.trim() || null;
    return {
      sr: i + 1,
      outwardId: o.id,
      outwardNumber: o.outwardNumber,
      date: o.date,
      billingName: billing ? addressLabel(billing) : "",
      billingAddress: billing,
      locationKitchen: locationKitchen(o.location, o.kitchen),
    };
  });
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
    select: { id: true, outwardNumber: true, date: true, billingAddress: true, location: true, kitchen: true },
    orderBy: [{ date: "asc" }, { outwardNumber: "asc" }],
  });

  return {
    ok: true,
    data: { from: filters.from as string, to: filters.to as string, billing, rows: toRegisterRows(outwards) },
  };
}
