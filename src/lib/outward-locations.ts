/**
 * Per-line locations on a stock outward. Each line can go to its own location; the challan
 * print and the Delivery Register group lines by location, and the outward keeps a short
 * summary ("R&R, 54 Acre") in its own `location` field for lists and search.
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

/**
 * The same lines reordered so each location's lines sit together, in the order each location
 * first appears, with lines without a location last (the challan print's order). The outward
 * form keeps its rows this way so every location is one block.
 */
export function orderLinesByLocation<T extends { location?: string | null }>(lines: readonly T[]): T[] {
  return groupLinesByLocation(lines.map((line) => ({ line, location: line.location ?? null }))).flatMap((g) =>
    g.lines.map((x) => x.line),
  );
}

export type LocationBlock = {
  /** The block's location as written on its first row ("" when it has none). */
  location: string;
  /** Index of the block's first row, and one past its last row. */
  start: number;
  end: number;
};

/** Runs of consecutive rows with the same location (case and spaces ignored): the form's blocks. */
export function locationBlocks(lines: readonly { location?: string | null }[]): LocationBlock[] {
  const blocks: LocationBlock[] = [];
  lines.forEach((line, index) => {
    const last = blocks[blocks.length - 1];
    if (last && locationKey(last.location) === locationKey(line.location)) last.end = index + 1;
    else blocks.push({ location: normalizeLocation(line.location) ?? "", start: index, end: index + 1 });
  });
  return blocks;
}
