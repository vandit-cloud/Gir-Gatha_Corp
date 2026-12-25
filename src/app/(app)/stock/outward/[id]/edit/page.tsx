import { notFound, redirect } from "next/navigation";
import { OutwardStatus } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shared/page-header";
import { OutwardForm } from "@/components/stock-outward/outward-form";
import { getOutwardOrderId } from "@/lib/services/outward-order-id";

export const metadata = { title: "Edit Stock Outward" };

export default async function EditStockOutwardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePermission("STOCK_OUTWARD_EDIT");
  const { id } = await params;

  const outward = await prisma.stockOutward.findUnique({
    where: { id },
    // Same row order as the details page and the challan print.
    include: { items: { orderBy: { id: "asc" } } },
  });
  if (!outward) notFound();
  const EDITABLE: OutwardStatus[] = [OutwardStatus.DRAFT, OutwardStatus.APPROVED, OutwardStatus.ISSUED];
  if (!EDITABLE.includes(outward.status)) {
    redirect(`/stock/outward/${id}`);
  }

  const issued = outward.status === OutwardStatus.ISSUED;
  // An issued outward's quantities have already left its warehouse; add them back so
  // the form shows what is available for this outward.
  const ownIssuedByItem = new Map<string, number>();
  if (issued) {
    for (const line of outward.items) {
      ownIssuedByItem.set(line.itemId, (ownIssuedByItem.get(line.itemId) ?? 0) + Number(line.requestedQty));
    }
  }
  const lineItemIds = outward.items.map((line) => line.itemId);
  const [warehouses, items, vehicles, drivers, savedAddresses, savedLocations, savedKitchens, settingsOrderId] = await Promise.all([
    // Keep the draft's current warehouse/items selectable even if since deactivated.
    prisma.warehouse.findMany({
      where: { OR: [{ status: "ACTIVE" }, { id: outward.warehouseId }] },
      orderBy: { name: "asc" },
    }),
    prisma.item.findMany({
      where: { OR: [{ isActive: true }, { id: { in: lineItemIds } }] },
      orderBy: { name: "asc" },
      select: {
        id: true,
        sku: true,
        name: true,
        unit: true,
        warehouseStocks: { select: { warehouseId: true, quantity: true } },
      },
    }),
    // Archived vehicles and inactive drivers are hidden, except the ones this outward already uses.
    prisma.vehicle.findMany({
      where: { OR: [{ status: { not: "INACTIVE" } }, ...(outward.vehicleId ? [{ id: outward.vehicleId }] : [])] },
      orderBy: { vehicleNumber: "asc" },
    }),
    prisma.driver.findMany({
      where: { OR: [{ status: "ACTIVE" }, ...(outward.driverId ? [{ id: outward.driverId }] : [])] },
      orderBy: { fullName: "asc" },
    }),
    prisma.deliveryAddress.findMany({ orderBy: { address: "asc" }, select: { id: true, address: true } }),
    prisma.savedLocation.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.savedKitchen.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getOutwardOrderId(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title={`Edit ${outward.outwardNumber}`} description={
          issued
            ? "Update this issued outward. Stock is corrected by the difference from what was issued."
            : outward.status === OutwardStatus.APPROVED
              ? "Update this approved outward request. It stays approved and can still be issued."
              : "Update this draft outward request."
        }
      />
      <OutwardForm
        mode="edit"
        outwardId={outward.id}
        warehouses={warehouses.map((w) => ({ id: w.id, name: w.name }))}
        items={items.map((i) => ({
          id: i.id,
          sku: i.sku,
          name: i.name,
          unit: i.unit,
          stockByWarehouse: Object.fromEntries(
            i.warehouseStocks.map((s) => [
              s.warehouseId,
              Number(s.quantity) + (s.warehouseId === outward.warehouseId ? (ownIssuedByItem.get(i.id) ?? 0) : 0),
            ]),
          ),
        }))}
        vehicles={vehicles.map((v) => ({ id: v.id, vehicleNumber: v.vehicleNumber }))}
        drivers={drivers.map((d) => ({ id: d.id, fullName: d.fullName }))}
        savedAddresses={savedAddresses}
        savedLocations={savedLocations}
        savedKitchens={savedKitchens}
        // A saved outward keeps its own Order ID; a blank one gets the Settings value on save.
        orderId={outward.orderReference?.trim() || settingsOrderId}
        canRemoveAddresses={user.roleName === "Super Admin"}
        defaultValues={{
          date: outward.date.toISOString().slice(0, 10),
          department: outward.department ?? "",
          project: outward.project ?? "",
          warehouseId: outward.warehouseId,
          vehicleId: outward.vehicleId,
          driverId: outward.driverId,
          destination: outward.destination ?? "",
          deliveryAddress: outward.deliveryAddress ?? "",
          billingAddress: outward.billingAddress ?? "",
          sealNumber: outward.sealNumber ?? "",
          kitchen: outward.kitchen ?? "",
          crates: outward.crates ?? undefined,
          setTemp: outward.setTemp ?? "",
          displayTemp: outward.displayTemp ?? "",
          departureTemp: outward.departureTemp ?? "",
          showSummary: outward.showSummary,
          receiver: outward.receiver ?? "",
          purpose: outward.purpose ?? "",
          remarks: outward.remarks ?? "",
          items: outward.items.map((line) => ({
            itemId: line.itemId,
            requestedQty: Number(line.requestedQty),
            unit: line.unit,
            batchNumber: line.batchNumber ?? "",
            serialNumber: line.serialNumber ?? "",
            crates: line.crates ?? undefined,
            location: line.location ?? "",
          })),
        }}
      />
    </div>
  );
}
