/**
 * Per-line locations on a stock outward. Each line can go to its own location; the
 * Delivery Register and the challan print group lines by location, the challan's Summary
 * groups them by item, and the outward keeps a short summary ("R&R, 54 Acre") in its own `location` field for lists and search.
 */

/** Trims and collapses inner spaces; blank becomes null. */
export function normalizeLocation(value: string | null | undefined): string | null {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text || null;
}

/** Locations are matched without regard to case or extra spaces ("r&r " = "R&R"). */
function locationKey(value: string | null | undefined): string {
  return normalizeLocation(value)?.toLowerCase() ?? "";
}

export type LocationGroup<T> = {
  /** The location as first written on the outward, or null for lines without one. */
  location: string | null;
  lines: T[];
};

/**
 * Groups lines by location in the order each location first appears; lines without a location
 * come last. The same location on rows that are not next to each other (A, B, A) still forms
 * one group, so a location is never printed twice.
 */
export function groupLinesByLocation<T extends { location: string | null }>(lines: readonly T[]): LocationGroup<T>[] {
  const groups = new Map<string, LocationGroup<T>>();
  for (const line of lines) {
    const key = locationKey(line.location);
    let group = groups.get(key);
    if (!group) {
      group = { location: normalizeLocation(line.location), lines: [] };
      groups.set(key, group);
    }
    group.lines.push(line);
  }
  const blank = groups.get("");
  groups.delete("");
  return blank ? [...groups.values(), blank] : [...groups.values()];
}

/** Distinct line locations in first-appearance order, joined with ", "; null when no line has one. */
export function locationSummary(lines: readonly { location?: string | null }[]): string | null {
  const seen = new Map<string, string>();
  for (const line of lines) {
    const location = normalizeLocation(line.location);
    if (location && !seen.has(location.toLowerCase())) seen.set(location.toLowerCase(), location);
  }
  return seen.size ? [...seen.values()].join(", ") : null;
}

export type ItemGroup<T> = {
  /** Item + unit, unique per group. */
  key: string;
  /** Every line of this item, in the order entered; the first one gives its code and name. */
  lines: T[];
  unit: string;
  total: number;
};

/** Rounds away float drift (quantities are stored with 3 decimals). */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Groups lines by item, in the order each item first appears, with the item's total across all
 * locations. The same item in two units (KG and EA) stays two groups, as the two can't be added.
 */
export function groupLinesByItem<T extends { itemId: string; unit: string; requestedQty: { toString(): string } }>(
  lines: readonly T[],
): ItemGroup<T>[] {
  const groups = new Map<string, ItemGroup<T>>();
  for (const line of lines) {
    const key = `${line.itemId}|${line.unit.trim().toUpperCase()}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, lines: [], unit: line.unit, total: 0 };
      groups.set(key, group);
    }
    group.lines.push(line);
    group.total = round3(group.total + Number(line.requestedQty));
  }
  return [...groups.values()];
}

/** Quantity totals per unit (upper-cased), in the order each unit first appears. */
export function subtotalsByUnit(
  lines: readonly { unit: string; requestedQty: { toString(): string } }[],
): { unit: string; total: number }[] {
  const totals = new Map<string, number>();
  for (const line of lines) {
    const unit = line.unit.trim().toUpperCase();
    totals.set(unit, round3((totals.get(unit) ?? 0) + Number(line.requestedQty)));
  }
  return [...totals].map(([unit, total]) => ({ unit, total }));
}
