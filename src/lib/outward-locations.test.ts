import { describe, expect, it } from "vitest";
import {
  groupLinesByLocation,
  locationBlocks,
  locationSummary,
  normalizeLocation,
  orderLinesByLocation,
  summariseItemsByLocation,
} from "./outward-locations";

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

  it("reorders rows so each location is together, blank last", () => {
    const rows = [line("1", "A"), line("2", null), line("3", "b"), line("4", "a "), line("5", "B")];
    expect(orderLinesByLocation(rows).map((l) => l.id)).toEqual(["1", "4", "3", "5", "2"]);
  });

  it("finds the blocks of consecutive rows with one location", () => {
    expect(locationBlocks([line("1", "R&R"), line("2", "r&r"), line("3", ""), line("4", null), line("5", "Sola")])).toEqual([
      { location: "R&R", start: 0, end: 2 },
      { location: "", start: 2, end: 4 },
      { location: "Sola", start: 4, end: 5 },
    ]);
    expect(locationBlocks([])).toEqual([]);
  });
});

describe("item summary across locations", () => {
  const l = (itemId: string, qty: number, location: string, unit = "KG") => ({
    id: `${itemId}-${location}`,
    itemId,
    unit,
    requestedQty: qty,
    location,
  });

  it("adds the same item across locations (client's example)", () => {
    const groups = groupLinesByLocation([
      l("almond", 10, "R&R"),
      l("napier", 20, "R&R"),
      l("napier", 10, "10 Acre"),
      l("almond", 5, "10 Acre"),
      l("banana", 20, "10 Acre"),
      l("almond", 10, "20 Acre"),
      l("napier", 20, "20 Acre"),
    ]);
    const rows = summariseItemsByLocation(groups);
    expect(rows.map((r) => [r.line.itemId, r.perLocation, r.total])).toEqual([
      ["almond", [10, 5, 10], 25],
      ["napier", [20, 10, 20], 50],
      ["banana", [0, 20, 0], 20],
    ]);
  });

  it("adds two lines of one item at one location, and keeps different units apart", () => {
    const groups = groupLinesByLocation([l("x", 1.1, "A"), l("x", 2.2, "A"), l("x", 5, "A", "EA")]);
    const rows = summariseItemsByLocation(groups);
    expect(rows.map((r) => [r.unit, r.total])).toEqual([
      ["KG", 3.3],
      ["EA", 5],
    ]);
  });
});
