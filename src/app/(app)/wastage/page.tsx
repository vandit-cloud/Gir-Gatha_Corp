import { Prisma, WastageReason, WastageStage } from "@prisma/client";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { getSessionUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { paginationSchema, paginationMeta } from "@/lib/validators/common";
import { WastageTable } from "@/components/wastage/wastage-table";
import { WastageFilters } from "@/components/wastage/wastage-filters";
import { RecordWastageDialog } from "@/components/wastage/record-wastage-dialog";

export const metadata = { title: "Wastage" };

export default async function WastagePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission("WASTAGE_VIEW");
  const user = await getSessionUser();
  const sp = await searchParams;
  const get = (key: string) => {
    const v = sp[key];
    return Array.isArray(v) ? v[0] : v;
  };

  const pagination = paginationSchema.parse({ page: get("page"), pageSize: get("pageSize") });
  const stage = get("stage") || "";
  const reason = get("reason") || "";
  const itemId = get("itemId") || "";
  const q = get("q")?.trim() || "";
  // Ignore malformed dates (e.g. ?dateFrom=abc) instead of passing Invalid Date to Prisma.
  const validDate = (v: string | undefined) =>
    v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v).getTime()) ? v : "";
  const dateFrom = validDate(get("dateFrom"));
  const dateTo = validDate(get("dateTo"));

  const where: Prisma.WastageWhereInput = {
    ...(q ? { wastageNumber: { contains: q, mode: "insensitive" } } : {}),
    ...(stage ? { stage: stage as WastageStage } : {}),
    ...(reason ? { reason: reason as WastageReason } : {}),
    ...(itemId ? { itemId } : {}),
    ...(dateFrom || dateTo
      ? {
          date: {
            ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
            ...(dateTo ? { lte: new Date(`${dateTo}T23:59:59`) } : {}),
          },
        }
      : {}),
  };

  const [total, records, items, warehouses, vendors] = await Promise.all([
    prisma.wastage.count({ where }),
    prisma.wastage.findMany({
      where,
      include: {
        item: { select: { name: true, unit: true } },
        warehouse: { select: { name: true } },
        supplier: { select: { companyName: true } },
        batch: { select: { batchNumber: true } },
        inward: { select: { id: true, inwardNumber: true } },
        recordedBy: { select: { name: true } },
        approvals: { orderBy: { requestedAt: "desc" }, take: 1, select: { decision: true } },
      },
      // date is stored at midnight, so createdAt breaks ties and keeps the newest record on top.
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      skip: (pagination.page - 1) * pagination.pageSize,
      take: pagination.pageSize,
    }),
    prisma.item.findMany({ select: { id: true, name: true, unit: true, warehouseId: true }, orderBy: { name: "asc" } }),
    prisma.warehouse.findMany({ select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    prisma.supplier.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, companyName: true },
      orderBy: { companyName: "asc" },
    }),
  ]);

  const rows = records.map((r) => ({
    id: r.id,
    wastageNumber: r.wastageNumber,
    date: r.date.toISOString(),
    stage: r.stage,
    itemName: r.item.name,
    itemUnit: r.item.unit,
    warehouseName: r.warehouse?.name ?? null,
    vendorName: r.supplier?.companyName ?? null,
    batchNumber: r.batch?.batchNumber ?? null,
    inwardId: r.inward?.id ?? null,
    inwardNumber: r.inward?.inwardNumber ?? null,
    quantity: Number(r.quantity),
    reason: r.reason,
    disposalMethod: r.disposalMethod,
    recordedByName: r.recordedBy.name,
    approvalDecision: r.approvals[0]?.decision ?? null,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Wastage"
        description="Sorting-floor waste (recorded automatically during grading) and manual warehouse disposals."
        actions={
          hasPermission(user, "WASTAGE_CREATE") ? (
            <RecordWastageDialog
              trigger={<Button>Record Disposal</Button>}
              itemOptions={items}
              warehouseOptions={warehouses}
              vendorOptions={vendors}
            />
          ) : undefined
        }
      />

      <WastageFilters itemOptions={items} initial={{ itemId, dateFrom, dateTo }} />

      <WastageTable rows={rows} pagination={paginationMeta(total, pagination)} />
    </div>
  );
}
