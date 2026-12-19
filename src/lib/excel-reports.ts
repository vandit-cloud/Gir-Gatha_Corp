import type { PermissionCode } from "@/lib/auth/permissions";

/**
 * The Excel Reports hub's list of reports. Each one already has its own page and Excel export;
 * the hub only collects the shared choices (type + period) and the report's own filters, then
 * links to them. Adding a report here makes it appear in the hub.
 *
 * Every report takes `from` / `to` (yyyy-MM-dd, at most one month) plus the URL params of its
 * extra filters: "billing" = repeated `billing` (empty = all addresses), "vendorItems" =
 * `supplierId` (required) + `items` comma-separated (empty = all items).
 */
export type ExcelReportType = "inward" | "outward";
export type ExcelReportFilter = "billing" | "vendorItems";

export type ExcelReportDef = {
  key: string;
  type: ExcelReportType;
  title: string;
  description: string;
  permission: PermissionCode;
  filter: ExcelReportFilter;
  /** On-screen report (Preview). */
  pagePath: string;
  /** Excel download route. */
  exportPath: string;
};

export const EXCEL_REPORT_TYPES: { value: ExcelReportType; label: string; permission: PermissionCode }[] = [
  { value: "inward", label: "Inward", permission: "STOCK_INWARD_VIEW" },
  { value: "outward", label: "Outward", permission: "STOCK_OUTWARD_VIEW" },
];

export const EXCEL_REPORTS: ExcelReportDef[] = [
  {
    key: "vendor-summary",
    type: "inward",
    title: "Vendor Summary",
    description: "How much of each item a vendor delivered: received, wastage and good quantity, with totals.",
    permission: "STOCK_INWARD_VIEW",
    filter: "vendorItems",
    pagePath: "/stock/inward/vendor-summary",
    exportPath: "/api/exports/inward-vendor-summary",
  },
  {
    key: "outward-summary",
    type: "outward",
    title: "Outward Summary",
    description: "Every issued outward per item, with a Rejected Qty column to fill in and automatic totals.",
    permission: "STOCK_OUTWARD_VIEW",
    filter: "billing",
    pagePath: "/stock/outward/summary",
    exportPath: "/api/exports/outward-summary",
  },
  {
    key: "delivery-register",
    type: "outward",
    title: "Delivery Register",
    description: "One row per location of each issued outward, with blank Outward and Inward Officer / Driver columns to fill in.",
    permission: "STOCK_OUTWARD_VIEW",
    filter: "billing",
    pagePath: "/stock/outward/delivery-register",
    exportPath: "/api/exports/delivery-register",
  },
];

/** The URL query a report's page and Excel export both read. */
export function excelReportQuery(
  report: ExcelReportDef,
  choices: { from: string; to: string; billing: string[]; supplierId: string; itemIds: string[] },
): string {
  const params = new URLSearchParams({ from: choices.from, to: choices.to });
  if (report.filter === "billing") {
    choices.billing.forEach((b) => params.append("billing", b));
  } else {
    params.set("supplierId", choices.supplierId);
    if (choices.itemIds.length) params.set("items", choices.itemIds.join(","));
  }
  return params.toString();
}
