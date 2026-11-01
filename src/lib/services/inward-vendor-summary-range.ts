import { addDays, addMonths, format, isValid, parseISO } from "date-fns";

/** Vendor Summary period rules, shared by the filter form (browser) and the server. */

export type RangeCheck = { ok: true; from: Date; to: Date } | { ok: false; error: string };

/**
 * The latest end date allowed for a start date: one calendar month (1 Oct → 31 Oct,
 * 15 Feb → 14 Mar). A start late in a long month runs to the end of the next, shorter
 * month (31 Jan → 28 Feb) instead of stopping a day short.
 */
export function maxEndDate(from: string): string {
  const start = parseISO(from);
  const sameDayNextMonth = addMonths(start, 1);
  const clamped = sameDayNextMonth.getDate() !== start.getDate();
  return format(clamped ? sameDayNextMonth : addDays(sameDayNextMonth, -1), "yyyy-MM-dd");
}

/** Checks a yyyy-MM-dd period: both dates present and valid, start ≤ end, at most one month. */
export function checkRange(from?: string, to?: string): RangeCheck {
  if (!from || !to) return { ok: false, error: "Pick a start and an end date." };
  const start = parseISO(from);
  const end = parseISO(to);
  if (!isValid(start) || !isValid(end) || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return { ok: false, error: "Those dates aren't valid." };
  }
  if (to < from) return { ok: false, error: "The end date is before the start date." };
  if (to > maxEndDate(from)) {
    return {
      ok: false,
      error: `A report can cover at most one month. For a start of ${format(start, "dd MMM yyyy")}, pick an end date on or before ${format(parseISO(maxEndDate(from)), "dd MMM yyyy")}.`,
    };
  }
  return { ok: true, from: start, to: end };
}

