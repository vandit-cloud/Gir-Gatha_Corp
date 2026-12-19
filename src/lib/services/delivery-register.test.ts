import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const { toRegisterRows } = await import("./delivery-register");

type Raw = Parameters<typeof toRegisterRows>[0][number];

const outward = (n: number, extra: Partial<Raw> = {}): Raw => ({
  id: `id${n}`,
  outwardNumber: `OUT-2026-00000${n}`,
  date: new Date(Date.UTC(2026, 11, n)),
  billingAddress: "Hotel Sayaji Kitchens\nAhmedabad\nGSTIN 24ABC",
  kitchen: "Cafe",
  items: [{ location: "Sola" }],
  ...extra,
});

describe("delivery register rows", () => {
  it("numbers rows in the order given and keeps the outward number", () => {
    const rows = toRegisterRows([outward(1), outward(2), outward(3)]);
    expect(rows.map((r) => r.sr)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.outwardNumber)).toEqual(["OUT-2026-000001", "OUT-2026-000002", "OUT-2026-000003"]);
  });

  it("shows the bill-to name (first line) and keeps the full address", () => {
    const [row] = toRegisterRows([outward(1)]);
    expect(row.billingName).toBe("Hotel Sayaji Kitchens");
    expect(row.billingAddress).toBe("Hotel Sayaji Kitchens\nAhmedabad\nGSTIN 24ABC");
  });

  it("puts location and kitchen together, or whichever one is there", () => {
    const rows = toRegisterRows([
      outward(1),
      outward(2, { kitchen: null }),
      outward(3, { items: [{ location: "  " }], kitchen: "Main Kitchen" }),
      outward(4, { items: [{ location: null }], kitchen: null, billingAddress: "   " }),
    ]);
    expect(rows.map((r) => r.locationKitchen)).toEqual(["Sola / Cafe", "Sola", "Main Kitchen", ""]);
    expect(rows[3].billingName).toBe("");
    expect(rows[3].billingAddress).toBeNull();
  });

  it("gives one row per location, in challan order, numbered across the register", () => {
    const rows = toRegisterRows([
      outward(1, {
        kitchen: null,
        items: [{ location: "R&R" }, { location: null }, { location: "54 Acre" }, { location: "r&r " }],
      }),
      outward(2, { kitchen: null }),
    ]);
    expect(rows.map((r) => [r.sr, r.outwardNumber, r.locationKitchen])).toEqual([
      [1, "OUT-2026-000001", "R&R"],
      [2, "OUT-2026-000001", "54 Acre"],
      [3, "OUT-2026-000001", ""],
      [4, "OUT-2026-000002", "Sola"],
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(4);
  });

  it("still lists an outward that has no lines", () => {
    const rows = toRegisterRows([outward(1, { items: [] })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].locationKitchen).toBe("Cafe");
  });
});
