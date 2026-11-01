import Link from "next/link";
import { format, parseISO } from "date-fns";
import { CalendarSearch, Download, PackageCheck, PackageX, Trash, Truck } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { getVendorSummary, itemsLabel, parseItemIds } from "@/lib/services/inward-vendor-summary";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { VendorSummaryFilters } from "@/components/stock-inward/vendor-summary-filters";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Vendor Summary" };

const qty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const day = (ymd: string) => format(parseISO(ymd), "dd MMM yyyy");

export default async function VendorSummaryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission("STOCK_INWARD_VIEW");
  const sp = await searchParams;
  const pick = (key: string) => (typeof sp[key] === "string" ? (sp[key] as string) : undefined);
  const filters = {
    supplierId: pick("supplierId"),
    itemIds: parseItemIds(pick("items"), pick("itemId")),
    from: pick("from"),
    to: pick("to"),
  };

  const [suppliers, items, result] = await Promise.all([
    prisma.supplier.findMany({ orderBy: { companyName: "asc" }, select: { id: true, companyName: true } }),
    prisma.item.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, sku: true, itemCode: true },
    }),
    filters.supplierId ? getVendorSummary(filters) : null,
  ]);
  const summary = result?.ok ? result.data : null;
  const exportParams = new URLSearchParams();
  if (filters.supplierId) exportParams.set("supplierId", filters.supplierId);
  if (filters.itemIds.length) exportParams.set("items", filters.itemIds.join(","));
  if (filters.from) exportParams.set("from", filters.from);
  if (filters.to) exportParams.set("to", filters.to);
  const exportHref = summary ? `/api/exports/inward-vendor-summary?${exportParams.toString()}` : null;
  // A grand total only where it adds up two or more items of the same unit; for a unit with one
  // item it would just repeat that item's own total.
  const grandTotals = summary ? summary.unitTotals.filter((u) => u.items > 1) : [];
  const showUnitTotals = grandTotals.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vendor Summary"
        description="How much of each item a vendor delivered over any period (up to one month). Received inwards only."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/stock/inward">Back to Stock Inward</Link>
            </Button>
            {exportHref && (
              <Button asChild>
                <a href={exportHref}>
                  <Download className="mr-2 h-4 w-4" /> Download Excel
                </a>
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <CardContent className="pt-6">
          <VendorSummaryFilters
            key={`${filters.supplierId}|${filters.itemIds.join(",")}|${filters.from}|${filters.to}`}
            suppliers={suppliers}
            items={items}
            initial={filters}
          />
        </CardContent>
      </Card>

      {result && !result.ok && <p className="text-sm text-destructive">{result.error}</p>}

      {!filters.supplierId && (
        <EmptyState icon={CalendarSearch} title="Pick a vendor and a period" description="Then press Show Report to see what they delivered." />
      )}

      {summary && summary.lines.length === 0 && (
        <EmptyState
          icon={PackageX}
          title="Nothing received in this period"
          description={`No received inwards from ${summary.supplierName}${summary.itemNames.length ? ` for ${itemsLabel(summary.itemNames)}` : ""} between ${day(summary.from)} and ${day(summary.to)}.`}
        />
      )}

      {summary && summary.lines.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">
            <strong className="text-foreground">{summary.supplierName}</strong>
            {" · "}
            {itemsLabel(summary.itemNames)}
            {" · "}
            {day(summary.from)} – {day(summary.to)}
          </p>

          <div className="grid gap-3 sm:grid-cols-3">
            <SummaryTile icon={Truck} label="Deliveries" lines={[`${summary.deliveries}`]} />
            {/* One item: its totals right here. Several: a count, with the numbers in the table below. */}
            {summary.totals.length === 1 ? (
              <>
                <SummaryTile
                  icon={PackageCheck}
                  label="Received (good stock)"
                  lines={[`${qty(summary.totals[0].received)} ${summary.totals[0].unit}`]}
                />
                <SummaryTile icon={Trash} label="Wastage" lines={[`${qty(summary.totals[0].wastage)} ${summary.totals[0].unit}`]} />
              </>
            ) : (
              <>
                <SummaryTile
                  icon={PackageCheck}
                  label={`Received (good stock) · ${summary.totals.length} items`}
                  lines={summary.unitTotals.map((u) => `${qty(u.received)} ${u.unit}`)}
                />
                <SummaryTile icon={Trash} label="Wastage" lines={summary.unitTotals.map((u) => `${qty(u.wastage)} ${u.unit}`)} />
              </>
            )}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Totals by Item</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Deliveries</TableHead>
                      <TableHead className="text-right">Delivered</TableHead>
                      <TableHead className="text-right">Wastage</TableHead>
                      <TableHead className="text-right">Received</TableHead>
                      <TableHead>Unit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.totals.map((t) => (
                      <TableRow key={`${t.itemId}|${t.unit}`} className="font-medium">
                        <TableCell>{t.itemName}</TableCell>
                        <TableCell className="text-right tabular-nums">{t.deliveries}</TableCell>
                        <TableCell className="text-right tabular-nums">{qty(t.delivered)}</TableCell>
                        <TableCell className="text-right tabular-nums">{qty(t.wastage)}</TableCell>
                        <TableCell className="text-right tabular-nums">{qty(t.received)}</TableCell>
                        <TableCell>{t.unit}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  {showUnitTotals && (
                    <TableFooter>
                      {grandTotals.map((u) => (
                        <TableRow key={`unit-${u.unit}`} className="font-semibold">
                          <TableCell>
                            GRAND TOTAL ({u.unit}) · {u.items} {u.items === 1 ? "item" : "items"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{u.deliveries}</TableCell>
                          <TableCell className="text-right tabular-nums">{qty(u.delivered)}</TableCell>
                          <TableCell className="text-right tabular-nums">{qty(u.wastage)}</TableCell>
                          <TableCell className="text-right tabular-nums">{qty(u.received)}</TableCell>
                          <TableCell>{u.unit}</TableCell>
                        </TableRow>
                      ))}
                    </TableFooter>
                  )}
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Every Delivery</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Inward #</TableHead>
                      <TableHead>PO #</TableHead>
                      <TableHead>Invoice #</TableHead>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Delivered</TableHead>
                      <TableHead className="text-right">Wastage</TableHead>
                      <TableHead className="text-right">Received</TableHead>
                      <TableHead>Unit</TableHead>
                      <TableHead>Warehouse</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.lines.map((l, i) => (
                      <TableRow key={`${l.inwardId}-${i}`}>
                        <TableCell className="whitespace-nowrap">{format(l.date, "dd MMM yyyy")}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Link href={`/stock/inward/${l.inwardId}`} className="font-medium hover:underline">
                            {l.inwardNumber}
                          </Link>
                        </TableCell>
                        <TableCell>{l.poNumber ?? "—"}</TableCell>
                        <TableCell>{l.invoiceNumber ?? "—"}</TableCell>
                        <TableCell>{l.itemName}</TableCell>
                        <TableCell className="text-right tabular-nums">{qty(l.delivered)}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.wastage > 0 ? qty(l.wastage) : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{qty(l.received)}</TableCell>
                        <TableCell>{l.unit}</TableCell>
                        <TableCell>{l.warehouse}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    {summary.totals.map((t) => (
                      <TableRow key={`total-${t.itemId}|${t.unit}`} className="font-semibold">
                        <TableCell colSpan={4}>
                          TOTAL · {t.deliveries} {t.deliveries === 1 ? "delivery" : "deliveries"}
                        </TableCell>
                        <TableCell>{t.itemName}</TableCell>
                        <TableCell className="text-right tabular-nums">{qty(t.delivered)}</TableCell>
                        <TableCell className="text-right tabular-nums">{qty(t.wastage)}</TableCell>
                        <TableCell className="text-right tabular-nums">{qty(t.received)}</TableCell>
                        <TableCell colSpan={2}>{t.unit}</TableCell>
                      </TableRow>
                    ))}
                    {showUnitTotals &&
                      grandTotals.map((u) => (
                        <TableRow key={`grand-${u.unit}`} className="border-t-2 font-bold">
                          <TableCell colSpan={4}>
                            GRAND TOTAL ({u.unit}) · {u.deliveries} {u.deliveries === 1 ? "delivery" : "deliveries"}
                          </TableCell>
                          <TableCell>
                            {u.items} {u.items === 1 ? "item" : "items"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{qty(u.delivered)}</TableCell>
                          <TableCell className="text-right tabular-nums">{qty(u.wastage)}</TableCell>
                          <TableCell className="text-right tabular-nums">{qty(u.received)}</TableCell>
                          <TableCell colSpan={2}>{u.unit}</TableCell>
                        </TableRow>
                      ))}
                  </TableFooter>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function SummaryTile({
  icon: Icon,
  label,
  lines,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  lines: string[];
}) {
  return (
    <Card>
      <CardContent className="flex items-start gap-3 py-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          {lines.map((line) => (
            <p key={line} className="text-lg font-semibold tabular-nums">
              {line}
            </p>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
