import Link from "next/link";
import { format, parseISO } from "date-fns";
import { CalendarSearch, Download, PackageX } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { billingLabel, getBillingAddressOptions, parseBilling } from "@/lib/services/outward-summary";
import { getDeliveryRegister } from "@/lib/services/delivery-register";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { OutwardSummaryFilters } from "@/components/stock-outward/outward-summary-filters";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Delivery Register" };

const day = (ymd: string) => format(parseISO(ymd), "dd MMM yyyy");

export default async function DeliveryRegisterPage({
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
    asked ? getDeliveryRegister(filters) : null,
  ]);
  const register = result?.ok ? result.data : null;

  const exportParams = new URLSearchParams();
  if (filters.from) exportParams.set("from", filters.from);
  if (filters.to) exportParams.set("to", filters.to);
  filters.billing.forEach((b) => exportParams.append("billing", b));
  const exportHref = register?.rows.length ? `/api/exports/delivery-register?${exportParams.toString()}` : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Delivery Register"
        description="One row per location of each issued outward over any period (up to one month), with blank Outward and Inward Officer / Driver columns to fill in."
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
        <EmptyState icon={CalendarSearch} title="Pick a period" description="Then press Show Report to see the deliveries." />
      )}

      {register && register.rows.length === 0 && (
        <EmptyState
          icon={PackageX}
          title="Nothing issued in this period"
          description={`No issued outwards for ${billingLabel(register.billing)} between ${day(register.from)} and ${day(register.to)}.`}
        />
      )}

      {register && register.rows.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">
            <strong className="text-foreground">{billingLabel(register.billing)}</strong>
            {" · "}
            {day(register.from)} – {day(register.to)}
            {" · "}
            {register.rows.length} {register.rows.length === 1 ? "outward" : "outwards"}
          </p>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead rowSpan={2} className="border-r">Sr No.</TableHead>
                  <TableHead rowSpan={2} className="border-r">Outward No.</TableHead>
                  <TableHead rowSpan={2} className="border-r">Date</TableHead>
                  <TableHead rowSpan={2} className="border-r">Billing Address</TableHead>
                  <TableHead rowSpan={2} className="border-r">Location / Kitchen</TableHead>
                  <TableHead colSpan={2} className="border-r border-b text-center">Outward</TableHead>
                  <TableHead colSpan={2} className="border-b text-center">Inward</TableHead>
                </TableRow>
                <TableRow>
                  <TableHead className="border-r">Officer</TableHead>
                  <TableHead className="border-r">Driver</TableHead>
                  <TableHead className="border-r">Officer</TableHead>
                  <TableHead>Driver</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {register.rows.map((r) => (
                  <TableRow key={r.key}>
                    <TableCell className="tabular-nums">{r.sr}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Link href={`/stock/outward/${r.outwardId}`} className="font-medium hover:underline">
                        {r.outwardNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{format(r.date, "dd MMM yyyy")}</TableCell>
                    <TableCell title={r.billingAddress ?? undefined}>{r.billingName || "—"}</TableCell>
                    <TableCell>{r.locationKitchen || "—"}</TableCell>
                    <TableCell className="min-w-24 border-l" />
                    <TableCell className="min-w-24 border-l" />
                    <TableCell className="min-w-24 border-l" />
                    <TableCell className="min-w-24 border-l" />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
