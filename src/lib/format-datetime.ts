/**
 * Date + time in India time (IST), whatever time zone the server runs in.
 * Server components render on Render, whose clock is UTC, so plain date-fns
 * `format()` would show times 5h30m behind what the client sees on the wall.
 */
const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

/** e.g. "24 Nov 2026, 03:45 PM" */
export function formatDateTimeIST(value: Date): string {
  const parts = Object.fromEntries(IST.formatToParts(value).map((p) => [p.type, p.value]));
  return `${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute} ${parts.dayPeriod.toUpperCase()}`;
}
