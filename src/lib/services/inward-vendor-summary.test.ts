import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const { checkRange, maxEndDate, totalsByItem, fileSafe } = await import("./inward-vendor-summary");

describe("vendor summary period", () => {
  it("allows any period up to one calendar month", () => {
    expect(checkRange("2026-10-01", "2026-10-03").ok).toBe(true);
    expect(checkRange("2026-10-01", "2026-10-31").ok).toBe(true);
    expect(checkRange("2026-02-15", "2026-03-14").ok).toBe(true);
    expect(checkRange("2026-10-05", "2026-10-05").ok).toBe(true);
  });
  it("refuses longer periods, reversed or missing dates", () => {
    expect(checkRange("2026-10-01", "2026-11-01").ok).toBe(false);
    expect(checkRange("2026-10-10", "2026-10-09").ok).toBe(false);
    expect(checkRange("2026-10-10", undefined).ok).toBe(false);
    expect(checkRange("2026-13-40", "2026-10-09").ok).toBe(false);
  });
  it("computes the last allowed end date", () => {
    expect(maxEndDate("2026-10-01")).toBe("2026-10-31");
    expect(maxEndDate("2026-01-31")).toBe("2026-02-28");
    expect(maxEndDate("2026-01-15")).toBe("2026-02-14");
  });
});

describe("vendor summary totals", () => {
  const line = (inwardId: string, itemId: string, unit: string, received: number, wastage: number) => ({
    date: new Date(),
    inwardId,
    inwardNumber: inwardId,
    poNumber: null,
    invoiceNumber: null,
    warehouse: "W",
    itemId,
    itemName: itemId,
    itemCode: itemId,
    unit,
    delivered: received + wastage,
    wastage,
    received,
  });

  it("adds each item separately and counts deliveries", () => {
    const totals = totalsByItem([
      line("A", "Banana", "KG", 50, 0),
      line("B", "Banana", "KG", 50, 5),
      line("B", "Leaves", "PCS", 250, 10),
      line("B", "Banana", "KG", 0.1, 0.2),
    ]);
    expect(totals).toEqual([
      { itemId: "Banana", itemName: "Banana", unit: "KG", deliveries: 2, delivered: 105.3, wastage: 5.2, received: 100.1 },
      { itemId: "Leaves", itemName: "Leaves", unit: "PCS", deliveries: 1, delivered: 260, wastage: 10, received: 250 },
    ]);
  });

  it("makes file-name-safe text", () => {
    expect(fileSafe("Keebler, Bartell and Lang")).toBe("Keebler-Bartell-and-Lang");
  });
});
