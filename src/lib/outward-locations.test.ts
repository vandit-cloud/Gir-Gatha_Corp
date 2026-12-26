import { describe, expect, it } from "vitest";
import { groupLinesByItem, groupLinesByLocation, locationSummary, normalizeLocation, subtotalsByUnit } from "./outward-locations";

const line = (id: string, location: string | null) => ({ id, location });

describe("outward line locations", () => {
  it("tidies spaces and treats blank as no location", () => {
    expect(normalizeLocation("  54   Acre (Foodzone) ")).toBe("54 Acre (Foodzone)");
    expect(normalizeLocation("   ")).toBeNull();
    expect(normalizeLocation(undefined)).toBeNull();
  });

  it("groups by location in first-used order, keeping rows that are apart together", () => {
    const groups = groupLinesByLocation([line("1", "A"), line("2", "B"), line("3", "A"), line("4", "C")]);
    expect(groups.map((g) => [g.location, g.lines.map((l) => l.id)])).toEqual([
      ["A", ["1", "3"]],
      ["B", ["2"]],
      ["C", ["4"]],
    ]);
  });

  it("puts lines without a location last, and ignores case and extra spaces", () => {
    const groups = groupLinesByLocation([line("1", null), line("2", "R&R"), line("3", " "), line("4", "r&r ")]);
    expect(groups.map((g) => [g.location, g.lines.map((l) => l.id)])).toEqual([
      ["R&R", ["2", "4"]],
      [null, ["1", "3"]],
    ]);
  });

  it("returns a single unnamed group when no line has a location", () => {
    const groups = groupLinesByLocation([line("1", null), line("2", "")]);
    expect(groups).toHaveLength(1);
    expect(groups[0].location).toBeNull();
  });

  it("summarises distinct locations for lists and search", () => {
    expect(locationSummary([{ location: "R&R" }, { location: "54 Acre" }, { location: "r&r" }, {}])).toBe("R&R, 54 Acre");
    expect(locationSummary([{ location: "" }, { location: null }])).toBeNull();
  });
});

describe("challan lines grouped by item", () => {
  const l = (itemId: string, qty: number, location: string, unit = "KG") => ({ itemId, unit, requestedQty: qty, location });

  it("puts one item's lines from every location together, with its total", () => {
    const groups = groupLinesByItem([
      l("banana", 10, "R&R"),
      l("napier", 20, "R&R"),
      l("napier", 10, "10 Acre"),
      l("banana", 5, "10 Acre"),
      l("almond", 20, "10 Acre"),
    ]);
    expect(groups.map((g) => [g.lines[0].itemId, g.lines.map((x) => x.location), g.total])).toEqual([
      ["banana", ["R&R", "10 Acre"], 15],
      ["napier", ["R&R", "10 Acre"], 30],
      ["almond", ["10 Acre"], 20],
    ]);
  });

  it("keeps different units apart, ignores unit case, and rounds float drift", () => {
    const groups = groupLinesByItem([l("x", 1.1, "A"), l("x", 2.2, "B", "kg"), l("x", 5, "A", "EA")]);
    expect(groups.map((g) => [g.unit, g.total])).toEqual([
      ["KG", 3.3],
      ["EA", 5],
    ]);
  });
});

describe("subtotalsByUnit", () => {
  it("adds up each unit on its own, ignoring case and float drift", () => {
    const lines = [
      { unit: "EA", requestedQty: 50 },
      { unit: "kg", requestedQty: 1.1 },
      { unit: "KG", requestedQty: 2.2 },
      { unit: "EA", requestedQty: 20 },
    ];
    expect(subtotalsByUnit(lines)).toEqual([
      { unit: "EA", total: 70 },
      { unit: "KG", total: 3.3 },
    ]);
  });
});
