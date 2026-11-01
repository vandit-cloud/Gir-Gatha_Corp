import { describe, expect, it } from "vitest";
import { followUpInwardNumber, nextDocumentNumber, releaseDocumentNumber } from "./numbering";

/** In-memory stand-in for tx.numberSequence, enough for upsert + conditional updateMany. */
function fakeTx() {
  const seqs = new Map<string, number>();
  const numberSequence = {
    async upsert({ where, create }: { where: { key: string }; create: { lastValue: number } }) {
      const next = seqs.has(where.key) ? seqs.get(where.key)! + 1 : create.lastValue;
      seqs.set(where.key, next);
      return { key: where.key, lastValue: next };
    },
    async updateMany({ where }: { where: { key: string; lastValue: number } }) {
      if (seqs.get(where.key) !== where.lastValue) return { count: 0 };
      seqs.set(where.key, where.lastValue - 1);
      return { count: 1 };
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { numberSequence } as any;
}

const year = new Date().getFullYear();
const inw = (n: number) => `INW-${year}-${String(n).padStart(6, "0")}`;

describe("document numbering", () => {
  it("reuses the number of the newest document when it is deleted", async () => {
    const tx = fakeTx();
    await nextDocumentNumber(tx, "STOCK_INWARD");
    const second = await nextDocumentNumber(tx, "STOCK_INWARD");
    expect(await releaseDocumentNumber(tx, "STOCK_INWARD", second)).toBe(true);
    expect(await nextDocumentNumber(tx, "STOCK_INWARD")).toBe(inw(2));
  });

  it("leaves a gap when an older document is deleted", async () => {
    const tx = fakeTx();
    for (let i = 0; i < 3; i++) await nextDocumentNumber(tx, "STOCK_INWARD");
    expect(await releaseDocumentNumber(tx, "STOCK_INWARD", inw(2))).toBe(false);
    expect(await nextDocumentNumber(tx, "STOCK_INWARD")).toBe(inw(4));
  });

  it("never hands out an earlier gap after the newest is released", async () => {
    const tx = fakeTx();
    for (let i = 0; i < 3; i++) await nextDocumentNumber(tx, "STOCK_INWARD");
    await releaseDocumentNumber(tx, "STOCK_INWARD", inw(2)); // gap, no-op
    await releaseDocumentNumber(tx, "STOCK_INWARD", inw(3)); // newest, released
    expect(await nextDocumentNumber(tx, "STOCK_INWARD")).toBe(inw(3));
  });

  it("ignores numbers of another document type or format", async () => {
    const tx = fakeTx();
    await nextDocumentNumber(tx, "STOCK_INWARD");
    expect(await releaseDocumentNumber(tx, "STOCK_INWARD", `OUT-${year}-000001`)).toBe(false);
    expect(await releaseDocumentNumber(tx, "STOCK_INWARD", "garbage")).toBe(false);
  });
});

describe("follow-up inward numbering", () => {
  const root = "INW-2026-000045";
  it("starts at B and continues after the highest letter", () => {
    expect(followUpInwardNumber(root, [])).toBe(`${root}/B`);
    expect(followUpInwardNumber(root, [`${root}/B`])).toBe(`${root}/C`);
    expect(followUpInwardNumber(root, [`${root}/D`, `${root}/B`])).toBe(`${root}/E`);
  });
  it("rolls over from Z to AA and ignores other inwards' numbers", () => {
    expect(followUpInwardNumber(root, [`${root}/Z`])).toBe(`${root}/AA`);
    expect(followUpInwardNumber(root, ["INW-2026-000046/F"])).toBe(`${root}/B`);
  });
});
