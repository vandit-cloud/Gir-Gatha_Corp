import Link from "next/link";
import { format, parseISO } from "date-fns";
import { CalendarSearch, Download, PackageX } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import {
  billingLabel,
  getBillingAddressOptions,
  getOutwardSummary,
  parseBilling,
} from "@/lib/services/outward-summary";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { OutwardSummaryFilters } from "@/components/stock-outward/outward-summary-filters";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Outward Summary" };

const qty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const day = (ymd: string) => format(parseISO(ymd), "dd MMM yyyy");

export default async function OutwardSummaryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission("STOCK_OUTWARD_VIEW");
  const sp = await searchParams;
  const pick = (key: string) => (typeof sp[key] === "string" ? (sp[key] as string) : undefined);
  const billingParam = sp.billing;
  const filters = {
    from: pick("from"),
    to: pick("to"),
    billing: parseBilling(Array.isArray(billingParam) ? billingParam : billingParam ? [billingParam] : []),
  };
  const asked = Boolean(filters.from && filters.to);

  const [addresses, result] = await Promise.all([
    getBillingAddressOptions(),
    asked ? getOutwardSummary(filters) : null,
  ]);
  const summary = result?.ok ? result.data : null;

  const exportParams = new URLSearchParams();
  if (filters.from) exportParams.set("from", filters.from);
  if (filters.to) exportParams.set("to", filters.to);
  filters.billing.forEach((b) => exportParams.append("billing", b));
  const exportHref = summary ? `/api/exports/outward-summary?${exportParams.toString()}` : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Outward Summary"
        description="Every issued outward per item over any period (up to one month), with a blank Rejected Qty column to fill in."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/stock/outward">Back to Stock Outward</Link>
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
          <OutwardSummaryFilters
            key={`${filters.from}|${filters.to}|${filters.billing.join("¦")}`}
            addresses={addresses}
            initial={filters}
          />
        </CardContent>
      </Card>

      {result && !result.ok && <p className="text-sm text-destructive">{result.error}</p>}

      {!asked && (
        <EmptyState icon={CalendarSearch} title="Pick a period" description="Then press Show Report to see what went out." />
      )}

      {summary && summary.sections.length === 0 && (
        <EmptyState
          icon={PackageX}
          title="Nothing issued in this period"
          description={`No issued outwards for ${billingLabel(summary.billing)} between ${day(summary.from)} and ${day(summary.to)}.`}
        />
      )}

      {summary && summary.sections.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">
            <strong className="text-foreground">{billingLabel(summary.billing)}</strong>
            {" · "}
            {day(summary.from)} – {day(summary.to)}
            {" · "}
            {summary.outwards} {summary.outwards === 1 ? "outward" : "outwards"}, {summary.sections.length}{" "}
            {summary.sections.length === 1 ? "item" : "items"}
          </p>

          {summary.sections.map((s) => (
            <Card key={`${s.itemId}|${s.unit}`}>
              <CardHeader>
                <CardTitle className="text-base">
                  {s.itemName} <span className="font-normal text-muted-foreground">({s.itemCode}) · {s.unit}</span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Outward No</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Location / Kitchen</TableHead>
                        <TableHead>Billing Address</TableHead>
                        <TableHead className="text-right">Qty ({s.unit})</TableHead>
                        <TableHead className="text-right">Rejected Qty</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {s.rows.map((r) => (
                        <TableRow key={r.outwardId}>
                          <TableCell className="whitespace-nowrap">
                            <Link href={`/stock/outward/${r.outwardId}`} className="font-medium hover:underline">
                              {r.outwardNumber}
                            </Link>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{format(r.date, "dd MMM yyyy")}</TableCell>
                          <TableCell>{r.locationKitchen || "—"}</TableCell>
                          <TableCell className="max-w-xs text-xs whitespace-pre-line">{r.billingAddress ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{qty(r.qty)}</TableCell>
                          <TableCell />
                        </TableRow>
                      ))}
                    </TableBody>
                    <TableFooter>
                      <TableRow className="font-semibold">
                        <TableCell colSpan={4}>
                          TOTAL · {s.rows.length} {s.rows.length === 1 ? "outward" : "outwards"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {qty(s.total)} {s.unit}
                        </TableCell>
                        <TableCell />
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
              </CardContent>
            </Card>
          ))}
        </>
      )}
    </div>
  );
}
