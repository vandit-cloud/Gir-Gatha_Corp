import Link from "next/link";
import { ClipboardList, FileSpreadsheet, Plus } from "lucide-react";
import { OutwardStatus, type Prisma } from "@prisma/client";
import { requirePermission, hasPermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { paginationSchema, paginationMeta, isOneOf } from "@/lib/validators/common";
import { PageHeader } from "@/components/shared/page-header";
import { TableSearchInput } from "@/components/shared/table-search-input";
import { UrlSelectFilter } from "@/components/shared/url-select-filter";
import { OutwardListTable, type OutwardRow } from "@/components/stock-outward/outward-list-table";
import { OutwardStatusQuickFilter } from "@/components/stock-outward/outward-status-quick-filter";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Stock Outward" };

export default async function StockOutwardListPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePermission("STOCK_OUTWARD_VIEW");
  const sp = await searchParams;
  const pagination = paginationSchema.parse({ page: sp.page, pageSize: sp.pageSize });
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const status = typeof sp.status === "string" ? sp.status : undefined;
  const warehouseId = typeof sp.warehouseId === "string" ? sp.warehouseId : undefined;
  const department = typeof sp.department === "string" ? sp.department : undefined;
  const kitchen = typeof sp.kitchen === "string" ? sp.kitchen : undefined;

  const where: Prisma.StockOutwardWhereInput = {
    ...(isOneOf(status, Object.values(OutwardStatus)) ? { status } : {}),
    ...(warehouseId ? { warehouseId } : {}),
    ...(department ? { department } : {}),
    ...(kitchen ? { kitchen } : {}),
    ...(q
      ? {
          OR: [
            { outwardNumber: { contains: q, mode: "insensitive" as const } },
            { department: { contains: q, mode: "insensitive" as const } },
            { project: { contains: q, mode: "insensitive" as const } },
            { location: { contains: q, mode: "insensitive" as const } },
            { kitchen: { contains: q, mode: "insensitive" as const } },
            { billingAddress: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [total, outwards, warehouses, departments, kitchens] = await Promise.all([
    prisma.stockOutward.count({ where }),
    prisma.stockOutward.findMany({
      where,
      include: { warehouse: true, requestedBy: true, approvedBy: true },
      orderBy: { createdAt: "desc" },
      skip: (pagination.page - 1) * pagination.pageSize,
      take: pagination.pageSize,
    }),
    prisma.warehouse.findMany({ orderBy: { name: "asc" } }),
    prisma.stockOutward.findMany({
      where: { department: { not: null } },
      select: { department: true },
      distinct: ["department"],
    }),
    prisma.stockOutward.findMany({
      where: { kitchen: { not: null } },
      select: { kitchen: true },
      distinct: ["kitchen"],
      orderBy: { kitchen: "asc" },
    }),
  ]);

  const rows: OutwardRow[] = outwards.map((outward) => ({
    id: outward.id,
    outwardNumber: outward.outwardNumber,
    date: outward.date.toISOString(),
    department: outward.department,
    project: outward.project,
    location: outward.location,
    kitchen: outward.kitchen,
    billingAddress: outward.billingAddress,
    warehouseName: outward.warehouse.name,
    status: outward.status,
    requestedByName: outward.requestedBy.name,
    approvedByName: outward.approvedBy?.name ?? null,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock Outward"
        description="Issue stock to departments, projects and external destinations."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/stock/outward/summary">
                <FileSpreadsheet className="mr-2 h-4 w-4" /> Outward Summary
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/stock/outward/delivery-register">
                <ClipboardList className="mr-2 h-4 w-4" /> Delivery Register
              </Link>
            </Button>
            {hasPermission(user, "STOCK_OUTWARD_CREATE") && (
              <Button asChild>
                <Link href="/stock/outward/new">
                  <Plus className="mr-2 h-4 w-4" /> New Outward
                </Link>
              </Button>
            )}
          </div>
        }
      />
      <OutwardStatusQuickFilter />
      <div className="flex flex-wrap items-center gap-3">
        <TableSearchInput placeholder="Search by outward #, department, project, location, kitchen or billing..." />
        <UrlSelectFilter
          paramKey="status"
          placeholder="All Statuses"
          options={Object.values(OutwardStatus).map((s) => ({ value: s, label: s }))}
        />
        <UrlSelectFilter
          paramKey="warehouseId"
          placeholder="All Warehouses"
          options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
        />
        {departments.length > 0 && (
          <UrlSelectFilter
            paramKey="department"
            placeholder="All Departments"
            options={departments
              .filter((d) => d.department)
              .map((d) => ({ value: d.department as string, label: d.department as string }))}
          />
        )}
        {kitchens.length > 0 && (
          <UrlSelectFilter
            paramKey="kitchen"
            placeholder="All Kitchens"
            options={kitchens
              .filter((k) => k.kitchen)
              .map((k) => ({ value: k.kitchen as string, label: k.kitchen as string }))}
          />
        )}
      </div>
      <OutwardListTable
        // A new page or filter starts with nothing ticked and no old bulk result showing.
        key={JSON.stringify(sp)}
        data={rows}
        pagination={paginationMeta(total, pagination)}
        canBulk={user.roleName === "Super Admin"}
      />
    </div>
  );
}
