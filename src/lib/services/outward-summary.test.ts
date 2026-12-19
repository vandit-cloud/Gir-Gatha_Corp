import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const { groupByItem, locationKitchen, addressLabel, billingLabel, parseBilling, NO_BILLING } = await import(
  "./outward-summary"
);

const line = (outwardId: string, day: number, itemId: string, unit: string, qty: number) => ({
  outwardId,
  outwardNumber: `OUT-${outwardId}`,
  date: new Date(Date.UTC(2026, 10, day)),
  locationKitchen: "Site A / K1",
  billingAddress: "Gir Gatha\nAhmedabad",
  qty,
  itemId,
  itemName: itemId === "bargad" ? "Bargad Leaves" : "Banana",
  itemCode: itemId.toUpperCase(),
  unit,
});

describe("outward summary grouping", () => {
  it("gives each item its own section with one row per outward and a total", () => {
    const sections = groupByItem([
      line("1", 1, "bargad", "KG", 50),
      line("1", 1, "banana", "EA", 40),
      line("2", 2, "bargad", "KG", 40.5),
      line("3", 3, "bargad", "KG", 60),
    ]);
    expect(sections.map((s) => s.itemName)).toEqual(["Banana", "Bargad Leaves"]);
    const bargad = sections[1];
    expect(bargad.rows.map((r) => r.outwardNumber)).toEqual(["OUT-1", "OUT-2", "OUT-3"]);
    expect(bargad.total).toBe(150.5);
    expect(sections[0].total).toBe(40);
  });

  it("adds two lines of the same item on one outward into one row", () => {
    const [s] = groupByItem([line("1", 1, "bargad", "KG", 0.1), line("1", 1, "bargad", "KG", 0.2)]);
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0].qty).toBe(0.3);
    expect(s.total).toBe(0.3);
  });

  it("keeps a row per location when one outward sends the item to two places", () => {
    const [s] = groupByItem([
      { ...line("1", 1, "bargad", "KG", 10), locationKitchen: "R&R" },
      { ...line("1", 1, "bargad", "KG", 20), locationKitchen: "54 Acre" },
      { ...line("1", 1, "bargad", "KG", 5), locationKitchen: "r&r" },
    ]);
    expect(s.rows.map((r) => [r.locationKitchen, r.qty])).toEqual([
      ["R&R", 15],
      ["54 Acre", 20],
    ]);
    expect(new Set(s.rows.map((r) => r.key)).size).toBe(2);
    expect(s.total).toBe(35);
  });

  it("never adds different units together", () => {
    const sections = groupByItem([line("1", 1, "bargad", "KG", 5), line("2", 2, "bargad", "EA", 3)]);
    expect(sections).toHaveLength(2);
  });
});

describe("outward summary labels", () => {
  it("joins location and kitchen", () => {
    expect(locationKitchen("Site A", "K1")).toBe("Site A / K1");
    expect(locationKitchen(null, " K1 ")).toBe("K1");
    expect(locationKitchen(null, null)).toBe("");
  });
  it("labels addresses by their first line", () => {
    expect(addressLabel("\n Gir Gatha Corp \nAhmedabad")).toBe("Gir Gatha Corp");
    expect(billingLabel([])).toBe("All billing addresses");
    expect(billingLabel(["ABC Foods\nSurat", NO_BILLING])).toBe("ABC Foods, No billing address");
    // Kept exactly as stored (an address saved with a trailing space must still match).
    expect(parseBilling(["a \n", "", "  ", "b"])).toEqual(["a \n", "b"]);
  });
});
