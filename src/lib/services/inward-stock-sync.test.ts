import { describe, expect, it } from "vitest";
import { goodQtyChanges } from "./inward-stock-sync";

describe("received inward stock changes", () => {
  it("takes typed wastage out of the warehouse", () => {
    // 250 received, then 110 found rotten: the line drops to 140.
    expect(
      goodQtyChanges([{ itemId: "leaf", quantity: 250, wastageQty: 0 }], [{ itemId: "leaf", quantity: 140, wastageQty: 110 }]),
    ).toEqual([{ itemId: "leaf", change: -110, wastageUp: true }]);
  });

  it("only moves what this edit changed, not earlier wastage", () => {
    // 110 was saved earlier (warehouse may already be corrected); now 10 more.
    expect(
      goodQtyChanges([{ itemId: "leaf", quantity: 140, wastageQty: 110 }], [{ itemId: "leaf", quantity: 130, wastageQty: 120 }]),
    ).toEqual([{ itemId: "leaf", change: -10, wastageUp: true }]);
  });

  it("adds back when wastage is lowered, and ignores edits that change no quantity", () => {
    expect(
      goodQtyChanges([{ itemId: "leaf", quantity: 140, wastageQty: 110 }], [{ itemId: "leaf", quantity: 160, wastageQty: 90 }]),
    ).toEqual([{ itemId: "leaf", change: 20, wastageUp: false }]);
    expect(goodQtyChanges([{ itemId: "leaf", quantity: 140 }], [{ itemId: "leaf", quantity: "140" }])).toEqual([]);
  });

  it("adds up lines of the same item (two batches) and rounds float drift", () => {
    expect(
      goodQtyChanges(
        [
          { itemId: "a", quantity: 0.3 },
          { itemId: "a", quantity: 0.3 },
        ],
        [
          { itemId: "a", quantity: 0.1 },
          { itemId: "a", quantity: 0.2 },
        ],
      ),
    ).toEqual([{ itemId: "a", change: -0.3, wastageUp: false }]);
  });
});
