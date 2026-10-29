import { format } from "date-fns";
import { prisma } from "@/lib/prisma";
import type { GateActivityFilter } from "@/lib/validators/gate";

const entryInclude = {
  vehicle: true,
  driver: true,
  supplier: true,
  securityStaff: true,
  exit: { select: { timeOut: true } },
} as const;

export type GateItemLine = {
  id: string;
  itemCode: string;
  itemName: string;
  quantity: number;
  unit: string;
  crates: number | null;
  /** The item's total stock on hand now, across warehouses. */
  currentStock: number;
};

export type GateStockDoc = {
  id: string;
  kind: "INWARD" | "PROCUREMENT" | "OUTWARD";
  number: string;
  href: string;
  warehouse: string;
  lines: GateItemLine[];
};

export type GateVisitStock = { incoming: GateStockDoc[]; outgoing: GateStockDoc[] };

type GateVisit = { id: string; vehicleId: string; timeIn: Date; timeOut: Date | null };

/** Document dates are stored as UTC midnight of the chosen day, so compare by that day's key. */
const docDay = (d: Date) => d.toISOString().slice(0, 10);
const localDay = (d: Date) => format(d, "yyyy-MM-dd");

/** "500 KG" for the quantity security wrote at the gate, or null if none was recorded. */
export function gateQuantityLabel(entry: { quantity: unknown; quantityUnit: string | null }) {
  if (entry.quantity == null) return null;
  const n = Number(entry.quantity).toLocaleString("en-IN", { maximumFractionDigits: 3 });
  return entry.quantityUnit ? `${n} ${entry.quantityUnit}` : n;
}

const lineItemSelect ={ itemCode: true, name: true, currentStock: true } as const;

/**
 * Finds the stock documents that belong to each gate visit. Gate entries are not linked to
 * Stock Inward / Outward, so documents are matched on the vehicle and a document date that
 * falls between the day the vehicle came in and the day it left (today if still inside).
 * Procurements can also be linked to the gate entry directly. Incoming = Stock Inward and
 * Procurement; outgoing = Stock Outward. Cancelled / rejected documents are left out.
 */
export async function getGateVisitStock(visits: GateVisit[]): Promise<Map<string, GateVisitStock>> {
  const result = new Map<string, GateVisitStock>(visits.map((v) => [v.id, { incoming: [], outgoing: [] }]));
  if (visits.length === 0) return result;

  const windows = visits.map((v) => ({
    ...v,
    from: localDay(v.timeIn),
    to: localDay(v.timeOut ?? new Date()),
  }));
  const vehicleIds = [...new Set(visits.map((v) => v.vehicleId))];
  const dateRange = {
    gte: new Date(`${windows.reduce((min, w) => (w.from < min ? w.from : min), windows[0].from)}T00:00:00.000Z`),
    lte: new Date(`${windows.reduce((max, w) => (w.to > max ? w.to : max), windows[0].to)}T23:59:59.999Z`),
  };

  const [inwards, outwards, procurements] = await Promise.all([
    prisma.stockInward.findMany({
      where: { vehicleId: { in: vehicleIds }, date: dateRange, status: { not: "CANCELLED" } },
      include: { warehouse: { select: { name: true } }, items: { include: { item: { select: lineItemSelect } } } },
      orderBy: { inwardNumber: "asc" },
    }),
    prisma.stockOutward.findMany({
      where: { vehicleId: { in: vehicleIds }, date: dateRange, status: { notIn: ["CANCELLED", "REJECTED"] } },
      include: {
        warehouse: { select: { name: true } },
        items: { include: { item: { select: lineItemSelect } }, orderBy: { id: "asc" } },
      },
      orderBy: { outwardNumber: "asc" },
    }),
    prisma.procurement.findMany({
      where: {
        status: { not: "CANCELLED" },
        OR: [
          { gateEntryId: { in: visits.map((v) => v.id) } },
          { gateEntryId: null, vehicleId: { in: vehicleIds }, date: dateRange },
        ],
      },
      include: { warehouse: { select: { name: true } }, items: { include: { item: { select: lineItemSelect } } } },
      orderBy: { procurementNumber: "asc" },
    }),
  ]);

  const line = (
    l: { id: string; unit: string; item: { itemCode: string; name: string; currentStock: unknown } },
    quantity: unknown,
    crates: number | null = null,
  ): GateItemLine => ({
    id: l.id,
    itemCode: l.item.itemCode,
    itemName: l.item.name,
    quantity: Number(quantity),
    unit: l.unit,
    crates,
    currentStock: Number(l.item.currentStock),
  });
  const inWindow = (w: (typeof windows)[number], vehicleId: string | null, date: Date) =>
    vehicleId === w.vehicleId && docDay(date) >= w.from && docDay(date) <= w.to;

  for (const w of windows) {
    const stock = result.get(w.id)!;
    for (const p of procurements) {
      if (p.gateEntryId === w.id || (!p.gateEntryId && inWindow(w, p.vehicleId, p.date))) {
        stock.incoming.push({
          id: p.id,
          kind: "PROCUREMENT",
          number: p.procurementNumber,
          href: `/procurement/${p.id}`,
          warehouse: p.warehouse.name,
          lines: p.items.map((l) => line(l, l.quantity)),
        });
      }
    }
    for (const d of inwards.filter((d) => inWindow(w, d.vehicleId, d.date))) {
      stock.incoming.push({
        id: d.id,
        kind: "INWARD",
        number: d.inwardNumber,
        href: `/stock/inward/${d.id}`,
        warehouse: d.warehouse.name,
        lines: d.items.map((l) => line(l, l.quantity)),
      });
    }
    for (const d of outwards.filter((d) => inWindow(w, d.vehicleId, d.date))) {
      stock.outgoing.push({
        id: d.id,
        kind: "OUTWARD",
        number: d.outwardNumber,
        href: `/stock/outward/${d.id}`,
        warehouse: d.warehouse.name,
        lines: d.items.map((l) => line(l, l.requestedQty, l.crates)),
      });
    }
  }
  return result;
}

export async function getVehiclesCurrentlyInside() {
  return prisma.vehicleGateEntry.findMany({
    where: { status: "INSIDE" },
    include: entryInclude,
    orderBy: { timeIn: "desc" },
  });
}

export async function getVehiclesInsideCount() {
  return prisma.vehicleGateEntry.count({ where: { status: "INSIDE" } });
}

export async function getVehicleOptions() {
  return prisma.vehicle.findMany({
    select: { id: true, vehicleNumber: true, vehicleType: true, status: true },
    orderBy: { vehicleNumber: "asc" },
  });
}

export async function getDriverOptions() {
  return prisma.driver.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, fullName: true, mobile: true },
    orderBy: { fullName: "asc" },
  });
}

export async function getSupplierOptions() {
  return prisma.supplier.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, companyName: true },
    orderBy: { companyName: "asc" },
  });
}

export type GateActivityRow = {
  kind: "IN" | "OUT";
  id: string;
  entryId: string;
  documentNumber: string;
  vehicleId: string;
  vehicleNumber: string;
  driverName: string;
  supplierName: string | null;
  eventTime: Date;
  detail: string | null;
  /** Gate In rows carry the visit's incoming documents, Gate Out rows its outgoing ones. */
  stockDocs: GateStockDoc[];
};

/**
 * Combines VehicleGateEntry and VehicleGateExit rows into a single
 * chronological feed, filtered by an optional date range / vehicle, then
 * paginated in memory. Gate activity volume is small enough (per-vehicle,
 * per-visit events at a single depot gate) that this stays correct and fast
 * without needing a UNION query.
 */
export async function getRecentGateActivity(filter: GateActivityFilter) {
  const dateWhere: { gte?: Date; lte?: Date } = {};
  // Local start of day, matching the local end-of-day used for `to`.
  if (filter.from) dateWhere.gte = new Date(`${filter.from}T00:00:00`);
  if (filter.to) {
    const to = new Date(filter.to);
    to.setHours(23, 59, 59, 999);
    dateWhere.lte = to;
  }

  const entryWhere = {
    ...(filter.vehicleId ? { vehicleId: filter.vehicleId } : {}),
    ...(filter.from || filter.to ? { timeIn: dateWhere } : {}),
  };
  const exitWhere = {
    ...(filter.vehicleId ? { vehicleId: filter.vehicleId } : {}),
    ...(filter.from || filter.to ? { timeOut: dateWhere } : {}),
  };

  const [entries, exits, entryCount, exitCount] = await Promise.all([
    prisma.vehicleGateEntry.findMany({
      where: entryWhere,
      include: entryInclude,
      orderBy: { timeIn: "desc" },
      take: filter.page * filter.pageSize,
    }),
    prisma.vehicleGateExit.findMany({
      where: exitWhere,
      include: { vehicle: true, driver: true, gateEntry: true },
      orderBy: { timeOut: "desc" },
      take: filter.page * filter.pageSize,
    }),
    prisma.vehicleGateEntry.count({ where: entryWhere }),
    prisma.vehicleGateExit.count({ where: exitWhere }),
  ]);

  const rows: Omit<GateActivityRow, "stockDocs">[] = [
    ...entries.map((e): Omit<GateActivityRow, "stockDocs"> => ({
      kind: "IN",
      id: e.id,
      entryId: e.id,
      documentNumber: e.gateEntryNumber,
      vehicleId: e.vehicleId,
      vehicleNumber: e.vehicle.vehicleNumber,
      driverName: e.driver.fullName,
      supplierName: e.supplier?.companyName ?? null,
      eventTime: e.timeIn,
      detail: [e.purpose, gateQuantityLabel(e)].filter(Boolean).join(" · ") || null,
    })),
    ...exits.map((x): Omit<GateActivityRow, "stockDocs"> => ({
      kind: "OUT",
      id: x.id,
      entryId: x.gateEntryId,
      documentNumber: x.gateExitNumber,
      vehicleId: x.vehicleId,
      vehicleNumber: x.vehicle.vehicleNumber,
      driverName: x.driver.fullName,
      supplierName: null,
      eventTime: x.timeOut,
      detail: x.destination,
    })),
  ].sort((a, b) => b.eventTime.getTime() - a.eventTime.getTime());

  const total = entryCount + exitCount;
  const start = (filter.page - 1) * filter.pageSize;
  const paged = rows.slice(start, start + filter.pageSize);

  // One visit per gate entry on this page, whether it shows as its In row, its Out row or both.
  const visits = new Map<string, GateVisit>();
  for (const e of entries) {
    visits.set(e.id, { id: e.id, vehicleId: e.vehicleId, timeIn: e.timeIn, timeOut: e.exit?.timeOut ?? null });
  }
  for (const x of exits) {
    visits.set(x.gateEntryId, { id: x.gateEntryId, vehicleId: x.vehicleId, timeIn: x.gateEntry.timeIn, timeOut: x.timeOut });
  }
  const pagedEntryIds = new Set(paged.map((r) => r.entryId));
  const stock = await getGateVisitStock([...visits.values()].filter((v) => pagedEntryIds.has(v.id)));

  return {
    rows: paged.map((r): GateActivityRow => {
      const s = stock.get(r.entryId);
      return { ...r, stockDocs: (r.kind === "IN" ? s?.incoming : s?.outgoing) ?? [] };
    }),
    total,
  };
}

export async function getGateEntryForPrint(entryId: string) {
  return prisma.vehicleGateEntry.findUnique({
    where: { id: entryId },
    include: {
      vehicle: true,
      driver: true,
      supplier: true,
      securityStaff: true,
      exit: true,
    },
  });
}
