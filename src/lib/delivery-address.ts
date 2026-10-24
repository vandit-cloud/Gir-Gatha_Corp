/**
 * Cleans up an address before it is saved to the shared DeliveryAddress list.
 * The saved list is unique on the cleaned text, so this decides which typed
 * variants count as "the same address" (and therefore don't create a duplicate).
 *
 * TODO: refine the rules — e.g. collapse repeated spaces, drop blank lines,
 * tidy spaces around commas. Keep line breaks: they are printed as typed.
 */
export function normalizeAddress(raw: string): string {
  return raw.trim();
}
