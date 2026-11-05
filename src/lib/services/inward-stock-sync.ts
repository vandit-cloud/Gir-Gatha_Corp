/**
 * Received-inward edits and warehouse stock. An edit always corrects the vendor's side; when the
 * user leaves "Update warehouse stock" ticked, the warehouse also moves by what THIS edit changed
 * in each item's good quantity (e.g. wastage 0 -> 110 takes 110 out). Gaps left by earlier edits
 * are not touched: they may already have been fixed with a stock adjustment.
 * Shared by the form (preview) and the server (posting), so it must not import prisma.
 */

type Line = { itemId: string; quantity: number | string | { toString(): string }; wastageQty?: number | string | { toString(): string } };

export type StockChange = {
  itemId: string;
  /** Positive = add to the warehouse, negative = take out. */
  change: number;
  /** The item's total wastage went up in this edit (so the removal is wastage). */
  wastageUp: boolean;
};

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const num = (v: Line["quantity"] | undefined) => Number(v ?? 0) || 0;

function sumByItem(lines: readonly Line[], pick: (l: Line) => number): Map<string, number> {
  const map = new Map<string, number>();
  for (const l of lines) {
    if (!l.itemId) continue;
    map.set(l.itemId, round3((map.get(l.itemId) ?? 0) + pick(l)));
  }
  return map;
}

/** Per item, how much the good (in-stock) quantity changed between the saved lines and the edited ones. */
export function goodQtyChanges(before: readonly Line[], after: readonly Line[]): StockChange[] {
  const qtyBefore = sumByItem(before, (l) => num(l.quantity));
  const qtyAfter = sumByItem(after, (l) => num(l.quantity));
  const wasteBefore = sumByItem(before, (l) => num(l.wastageQty));
  const wasteAfter = sumByItem(after, (l) => num(l.wastageQty));
  const itemIds = [...new Set([...qtyBefore.keys(), ...qtyAfter.keys()])].sort();
  return itemIds
    .map((itemId) => ({
      itemId,
      change: round3((qtyAfter.get(itemId) ?? 0) - (qtyBefore.get(itemId) ?? 0)),
      wastageUp: (wasteAfter.get(itemId) ?? 0) > (wasteBefore.get(itemId) ?? 0),
    }))
    .filter((c) => c.change !== 0);
}
