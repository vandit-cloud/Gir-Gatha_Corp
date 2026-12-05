"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Eye, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CheckboxMultiSelect } from "@/components/shared/checkbox-multi-select";
import { ItemMultiSelect } from "@/components/stock-inward/item-multi-select";
import { presets } from "@/components/stock-inward/vendor-summary-filters";
import { checkRange, maxEndDate } from "@/lib/services/inward-vendor-summary-range";
import { excelReportQuery, type ExcelReportDef, type ExcelReportType } from "@/lib/excel-reports";
import { cn } from "@/lib/utils";

type Option = { value: string; label: string };
type Supplier = { id: string; companyName: string };
type Item = { id: string; name: string; sku: string; itemCode: string };

/**
 * Excel Reports hub: ① Inward / Outward, ② period, ③ pick a report, ④ its own filters, then
 * Preview (the report's page) or Download Excel (its export). Type and period stay as they are
 * when switching report, so the client can pull several sheets for the same period.
 */
export function ExcelReportsHub({
  types,
  reports,
  billingOptions,
  suppliers,
  items,
}: {
  types: { value: ExcelReportType; label: string }[];
  reports: ExcelReportDef[];
  billingOptions: Option[];
  suppliers: Supplier[];
  items: Item[];
}) {
  const [type, setType] = useState<ExcelReportType>(types[0].value);
  const [from, setFrom] = useState(presets()[2].from);
  const [to, setTo] = useState(presets()[2].to);
  const [reportKey, setReportKey] = useState<string | null>(null);
  const [billingPick, setBillingPick] = useState({ all: true, selected: [] as string[] });
  const [supplierId, setSupplierId] = useState("");
  const [itemPick, setItemPick] = useState({ allItems: true, selected: [] as string[] });

  const typeReports = reports.filter((r) => r.type === type);
  const report = typeReports.find((r) => r.key === reportKey) ?? null;
  const range = checkRange(from, to);

  // Why the buttons are off, in plain words (null = ready).
  const problem = (() => {
    if (!report) return null;
    if (!range.ok) return range.error;
    if (report.filter === "billing" && !billingPick.all && billingPick.selected.length === 0) {
      return "Tick at least one billing address, or tick Select all addresses.";
    }
    if (report.filter === "vendorItems") {
      if (!supplierId) return "Pick a vendor.";
      if (!itemPick.allItems && itemPick.selected.length === 0) return "Tick at least one item, or tick Select all items.";
    }
    return null;
  })();

  const query =
    report && !problem
      ? excelReportQuery(report, {
          from,
          to,
          billing: billingPick.all ? [] : billingPick.selected,
          supplierId,
          itemIds: itemPick.allItems ? [] : itemPick.selected,
        })
      : null;

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="space-y-5 pt-6">
          <div className="space-y-2">
            <p className="text-sm font-medium">1. Type</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Report type">
              {types.map((t) => (
                <Button
                  key={t.value}
                  type="button"
                  variant={type === t.value ? "default" : "outline"}
                  aria-pressed={type === t.value}
                  onClick={() => {
                    setType(t.value);
                    setReportKey(null);
                  }}
                >
                  {t.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">2. Period</p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label htmlFor="xr-from" className="text-xs text-muted-foreground">
                  From
                </label>
                <Input id="xr-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
              </div>
              <div className="space-y-1">
                <label htmlFor="xr-to" className="text-xs text-muted-foreground">
                  To
                </label>
                <Input
                  id="xr-to"
                  type="date"
                  value={to}
                  min={from || undefined}
                  max={from ? maxEndDate(from) : undefined}
                  onChange={(e) => setTo(e.target.value)}
                  className="w-40"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Quick pick:</span>
              {presets().map((p) => (
                <Button
                  key={p.label}
                  type="button"
                  size="sm"
                  variant={from === p.from && to === p.to ? "secondary" : "outline"}
                  onClick={() => {
                    setFrom(p.from);
                    setTo(p.to);
                  }}
                >
                  {p.label}
                </Button>
              ))}
              <span className="text-xs text-muted-foreground">Any dates work, up to one month at a time.</span>
            </div>
            {!range.ok && <p className="text-sm text-destructive">{range.error}</p>}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-2">
        <p className="text-sm font-medium">3. Choose a report</p>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {typeReports.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={reportKey === r.key}
              onClick={() => setReportKey(r.key)}
              className="text-left"
            >
              <Card
                className={cn(
                  "h-full transition-shadow hover:shadow-md",
                  reportKey === r.key && "border-2 border-primary bg-muted/40",
                )}
              >
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FileSpreadsheet className="h-4 w-4 text-muted-foreground" /> {r.title}
                  </CardTitle>
                  <CardDescription>{r.description}</CardDescription>
                </CardHeader>
              </Card>
            </button>
          ))}
        </div>
      </div>

      {report && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">4. {report.title}: filters</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {report.filter === "billing" && (
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Billing address</span>
                {billingOptions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No issued outwards have a billing address yet.</p>
                ) : (
                  <CheckboxMultiSelect
                    options={billingOptions.map((a) => ({ value: a.value, label: a.label, search: a.value, title: a.value }))}
                    all={billingPick.all}
                    selected={billingPick.selected}
                    onChange={setBillingPick}
                    allLabel={{ checkbox: "Select all addresses", button: "All addresses" }}
                    noun="addresses"
                    placeholder="Choose addresses"
                    searchPlaceholder="Search name or address..."
                    emptyText="No addresses found."
                  />
                )}
              </div>
            )}

            {report.filter === "vendorItems" && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Vendor *</span>
                  <Select value={supplierId} onValueChange={setSupplierId}>
                    <SelectTrigger className="w-64" aria-label="Vendor">
                      <SelectValue placeholder="Pick a vendor" />
                    </SelectTrigger>
                    <SelectContent>
                      {suppliers.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.companyName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Items</span>
                  <ItemMultiSelect
                    items={items}
                    allItems={itemPick.allItems}
                    selected={itemPick.selected}
                    onChange={setItemPick}
                  />
                </div>
              </div>
            )}

            {problem && <p className="text-sm text-destructive">{problem}</p>}

            <div className="flex flex-wrap gap-2">
              {query ? (
                <>
                  <Button variant="outline" asChild>
                    <Link href={`${report.pagePath}?${query}`}>
                      <Eye className="mr-2 h-4 w-4" /> Preview
                    </Link>
                  </Button>
                  <Button asChild>
                    <a href={`${report.exportPath}?${query}`}>
                      <Download className="mr-2 h-4 w-4" /> Download Excel
                    </a>
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" disabled>
                    <Eye className="mr-2 h-4 w-4" /> Preview
                  </Button>
                  <Button disabled>
                    <Download className="mr-2 h-4 w-4" /> Download Excel
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
