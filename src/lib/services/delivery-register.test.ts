import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const { toRegisterRows } = await import("./delivery-register");

const outward = (n: number, extra: Partial<Parameters<typeof toRegisterRows>[0][number]> = {}) => ({
  id: `id${n}`,
  outwardNumber: `OUT-2026-00000${n}`,
  date: new Date(Date.UTC(2026, 11, n)),
  billingAddress: "Hotel Sayaji Kitchens\nAhmedabad\nGSTIN 24ABC",
  location: "Sola",
  kitchen: "Cafe",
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
      outward(3, { location: "  ", kitchen: "Main Kitchen" }),
      outward(4, { location: null, kitchen: null, billingAddress: "   " }),
    ]);
    expect(rows.map((r) => r.locationKitchen)).toEqual(["Sola / Cafe", "Sola", "Main Kitchen", ""]);
    expect(rows[3].billingName).toBe("");
    expect(rows[3].billingAddress).toBeNull();
  });
});
