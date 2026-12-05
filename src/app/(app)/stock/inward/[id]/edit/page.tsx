import { notFound, redirect } from "next/navigation";
import { InwardStatus, POStatus } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shared/page-header";
import { InwardForm } from "@/components/stock-inward/inward-form";

export const metadata = { title: "Edit Stock Inward" };

export default async function EditStockInwardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("STOCK_INWARD_EDIT");
  const { id } = await params;

  const inward = await prisma.stockInward.findUnique({
    where: { id },
    include: { items: true },
  });
  if (!inward) notFound();
  const EDITABLE: InwardStatus[] = [InwardStatus.DRAFT, InwardStatus.APPROVED, InwardStatus.RECEIVED];
  if (!EDITABLE.includes(inward.status)) {
    redirect(`/stock/inward/${id}`);
  }
  const received = inward.status === InwardStatus.RECEIVED;
  // A received inward's own quantities are already counted as received on its PO lines;
  // give them back so the form shows what this inward may receive.
  const ownReceivedByPoItem = new Map<string, number>();
  if (received) {
    for (const line of inward.items) {
      if (line.poItemId) {
        ownReceivedByPoItem.set(line.poItemId, (ownReceivedByPoItem.get(line.poItemId) ?? 0) + Number(line.poReceivedQty));
      }
    }
  }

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
    // Archived vehicles and inactive drivers are hidden, except the ones this inward already uses.
    prisma.vehicle.findMany({
      where: { OR: [{ status: { not: "INACTIVE" } }, ...(inward.vehicleId ? [{ id: inward.vehicleId }] : [])] },
      orderBy: { vehicleNumber: "asc" },
    }),
    prisma.driver.findMany({
      where: { OR: [{ status: "ACTIVE" }, ...(inward.driverId ? [{ id: inward.driverId }] : [])] },
      orderBy: { fullName: "asc" },
    }),
    prisma.purchaseOrder.findMany({
      // Keep this inward's own PO selectable even if it has since been fully received.
      where: {
        OR: [
          { status: { in: [POStatus.DRAFT, POStatus.PENDING_APPROVAL, POStatus.APPROVED, POStatus.PARTIALLY_RECEIVED] } },
          ...(inward.purchaseOrderId ? [{ id: inward.purchaseOrderId }] : []),
        ],
      },
      include: { items: true },
      orderBy: { poNumber: "asc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title={`Edit ${inward.inwardNumber}`} description={
          received
            ? "Update this received inward. PO received quantities follow your changes; warehouse stock does too while \"Update warehouse stock\" is ticked."
            : inward.status === InwardStatus.APPROVED
              ? "Update this approved inward. It stays approved and can still be marked received."
              : "Update this draft inward."
        }
      />
      <InwardForm
        mode="edit"
        inwardId={inward.id}
        received={received}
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
            remainingQty: Number(it.quantity) - Number(it.receivedQuantity) + (ownReceivedByPoItem.get(it.id) ?? 0),
            rate: Number(it.rate),
            taxPercent: it.taxPercent != null ? Number(it.taxPercent) : null,
          })),
        }))}
        defaultValues={{
          date: inward.date.toISOString().slice(0, 10),
          supplierId: inward.supplierId,
          purchaseOrderId: inward.purchaseOrderId,
          invoiceNumber: inward.invoiceNumber ?? "",
          vehicleId: inward.vehicleId,
          driverId: inward.driverId,
          warehouseId: inward.warehouseId,
          remarks: inward.remarks ?? "",
          items: inward.items.map((line) => ({
            itemId: line.itemId,
            poItemId: line.poItemId,
            quantity: Number(line.quantity),
            wastageQty: Number(line.wastageQty),
            unit: line.unit,
            batchNumber: line.batchNumber ?? "",
            serialNumber: line.serialNumber ?? "",
            expiryDate: line.expiryDate ? line.expiryDate.toISOString().slice(0, 10) : null,
            rate: line.rate != null ? Number(line.rate) : null,
            taxPercent: line.taxPercent != null ? Number(line.taxPercent) : null,
          })),
        }}
      />
    </div>
  );
}
