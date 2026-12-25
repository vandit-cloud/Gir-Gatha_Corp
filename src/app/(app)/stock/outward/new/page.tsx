import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shared/page-header";
import { OutwardForm } from "@/components/stock-outward/outward-form";
import { getOutwardOrderId } from "@/lib/services/outward-order-id";

export const metadata = { title: "New Stock Outward" };

export default async function NewStockOutwardPage() {
  const user = await requirePermission("STOCK_OUTWARD_CREATE");

  const [warehouses, items, vehicles, drivers, savedAddresses, savedLocations, savedKitchens, settingsOrderId] = await Promise.all([
    prisma.warehouse.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" } }),
    prisma.item.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        sku: true,
        name: true,
        unit: true,
        warehouseStocks: { select: { warehouseId: true, quantity: true } },
      },
    }),
    // Archived vehicles (status INACTIVE) are hidden from the picker.
    prisma.vehicle.findMany({ where: { status: { not: "INACTIVE" } }, orderBy: { vehicleNumber: "asc" } }),
    prisma.driver.findMany({ where: { status: "ACTIVE" }, orderBy: { fullName: "asc" } }),
    prisma.deliveryAddress.findMany({ orderBy: { address: "asc" }, select: { id: true, address: true } }),
    prisma.savedLocation.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.savedKitchen.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getOutwardOrderId(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="New Stock Outward"
        description="Request stock to be issued to a department, project or destination."
      />
      <OutwardForm
        warehouses={warehouses.map((w) => ({ id: w.id, name: w.name }))}
        items={items.map((i) => ({
          id: i.id,
          sku: i.sku,
          name: i.name,
          unit: i.unit,
          stockByWarehouse: Object.fromEntries(i.warehouseStocks.map((s) => [s.warehouseId, Number(s.quantity)])),
        }))}
        vehicles={vehicles.map((v) => ({ id: v.id, vehicleNumber: v.vehicleNumber }))}
        drivers={drivers.map((d) => ({ id: d.id, fullName: d.fullName }))}
        savedAddresses={savedAddresses}
        savedLocations={savedLocations}
        savedKitchens={savedKitchens}
        orderId={settingsOrderId}
        canRemoveAddresses={user.roleName === "Super Admin"}
      />
    </div>
  );
}
