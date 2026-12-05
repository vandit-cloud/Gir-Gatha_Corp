import { InwardStatus, POStatus } from "@prisma/client";
import { format, subDays } from "date-fns";
import { followUpInwardNumber } from "@/lib/numbering";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shared/page-header";
import { InwardForm, type FollowUpOption } from "@/components/stock-inward/inward-form";

export const metadata = { title: "New Stock Inward" };

/** How far back the "Next delivery of" list looks (a weekly PO's deliveries fit easily). */
const FOLLOW_UP_WINDOW_DAYS = 45;

export default async function NewStockInwardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission("STOCK_INWARD_CREATE");
  const sp = await searchParams;
  // "Add Next Delivery" on an inward opens this page with ?followUpOf=<id>.
  const followUpOf = typeof sp.followUpOf === "string" ? sp.followUpOf : undefined;

  // Only first deliveries are listed; a follow-up's own next delivery is filed under its first one.
  const requested = followUpOf
    ? await prisma.stockInward.findUnique({ where: { id: followUpOf }, select: { id: true, parentInwardId: true } })
    : null;
  const requestedRootId = requested ? (requested.parentInwardId ?? requested.id) : undefined;

  const parentCandidates = await prisma.stockInward.findMany({
    where: {
      parentInwardId: null,
      status: { not: InwardStatus.CANCELLED },
      OR: [
        { date: { gte: subDays(new Date(), FOLLOW_UP_WINDOW_DAYS) } },
        ...(requestedRootId ? [{ id: requestedRootId }] : []),
      ],
    },
    include: {
      supplier: { select: { companyName: true } },
      purchaseOrder: { select: { poNumber: true } },
      followUps: { select: { inwardNumber: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const followUpOptions: FollowUpOption[] = parentCandidates.map((inward) => ({
    id: inward.id,
    inwardNumber: inward.inwardNumber,
    date: format(inward.date, "dd MMM yyyy"),
    status: inward.status,
    supplierId: inward.supplierId,
    supplierName: inward.supplier?.companyName ?? null,
    purchaseOrderId: inward.purchaseOrderId,
    poNumber: inward.purchaseOrder?.poNumber ?? null,
    warehouseId: inward.warehouseId,
    nextNumber: followUpInwardNumber(inward.inwardNumber, inward.followUps.map((f) => f.inwardNumber)),
  }));
  const parent = followUpOptions.find((o) => o.id === requestedRootId);
  // A follow-up stays on its set's PO even once that PO is fully received, so list those POs too.
  const followUpPoIds = followUpOptions.flatMap((o) => (o.purchaseOrderId ? [o.purchaseOrderId] : []));

  const [warehouses, suppliers, items, vehicles, drivers, purchaseOrders] = await Promise.all([
    prisma.warehouse.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" } }),
    prisma.supplier.findMany({ where: { status: "ACTIVE" }, orderBy: { companyName: "asc" } }),
    prisma.item.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        sku: true,
        itemCode: true,
        name: true,
        unit: true,
        purchasePrice: true,
        taxPercent: true,
      },
    }),
    // Archived vehicles (status INACTIVE) are hidden from the picker.
    prisma.vehicle.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { vehicleNumber: "asc" } }),
    prisma.driver.findMany({ where: { status: "ACTIVE" }, orderBy: { fullName: "asc" } }),
    prisma.purchaseOrder.findMany({
      // Unapproved POs are listed (disabled) so the supplier's full PO list is visible.
      where: {
        OR: [
          { status: { in: [POStatus.DRAFT, POStatus.PENDING_APPROVAL, POStatus.APPROVED, POStatus.PARTIALLY_RECEIVED] } },
          { id: { in: followUpPoIds } },
        ],
      },
      include: { items: true },
      orderBy: { poNumber: "asc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={parent ? `Next Delivery · ${parent.nextNumber}` : "New Stock Inward"}
        description={
          parent
            ? `Items that arrived later against ${parent.inwardNumber}${parent.poNumber ? ` (${parent.poNumber})` : ""}.`
            : "Record incoming stock from a supplier or against a purchase order."
        }
      />
      <InwardForm
        followUpOptions={followUpOptions}
        defaultValues={
          parent
            ? {
                date: format(new Date(), "yyyy-MM-dd"),
                parentInwardId: parent.id,
                supplierId: parent.supplierId,
                purchaseOrderId: parent.purchaseOrderId,
                invoiceNumber: "",
                vehicleId: null,
                driverId: null,
                warehouseId: parent.warehouseId,
                remarks: "",
                items: [
                  {
                    itemId: "",
                    poItemId: null,
                    quantity: 0,
                    wastageQty: 0,
                    unit: "",
                    batchNumber: "",
                    serialNumber: "",
                    expiryDate: null,
                    rate: null,
                    taxPercent: null,
                  },
                ],
              }
            : undefined
        }
        warehouses={warehouses.map((w) => ({ id: w.id, name: w.name }))}
        suppliers={suppliers.map((s) => ({ id: s.id, companyName: s.companyName }))}
        items={items.map((i) => ({
          id: i.id,
          sku: i.sku,
          itemCode: i.itemCode,
          name: i.name,
          unit: i.unit,
          purchasePrice: i.purchasePrice != null ? Number(i.purchasePrice) : null,
          taxPercent: i.taxPercent != null ? Number(i.taxPercent) : null,
        }))}
        vehicles={vehicles.map((v) => ({ id: v.id, vehicleNumber: v.vehicleNumber }))}
        drivers={drivers.map((d) => ({ id: d.id, fullName: d.fullName }))}
        purchaseOrders={purchaseOrders.map((po) => ({
          id: po.id,
          poNumber: po.poNumber,
          supplierId: po.supplierId,
          status: po.status,
          items: po.items.map((it) => ({
            poItemId: it.id,
            itemId: it.itemId,
            remainingQty: Number(it.quantity) - Number(it.receivedQuantity),
            rate: Number(it.rate),
            taxPercent: it.taxPercent != null ? Number(it.taxPercent) : null,
          })),
        }))}
      />
    </div>
  );
}
