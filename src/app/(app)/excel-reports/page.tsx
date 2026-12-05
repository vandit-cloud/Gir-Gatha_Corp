import { requireAnyPermission, hasPermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { getBillingAddressOptions } from "@/lib/services/outward-summary";
import { EXCEL_REPORTS, EXCEL_REPORT_TYPES } from "@/lib/excel-reports";
import { PageHeader } from "@/components/shared/page-header";
import { ExcelReportsHub } from "@/components/excel-reports/excel-reports-hub";

export const metadata = { title: "Excel Reports" };

/** One place to build any Excel report: pick Inward / Outward, a period, a report and its filters. */
export default async function ExcelReportsPage() {
  const user = await requireAnyPermission("STOCK_INWARD_VIEW", "STOCK_OUTWARD_VIEW");
  const types = EXCEL_REPORT_TYPES.filter((t) => hasPermission(user, t.permission));
  const reports = EXCEL_REPORTS.filter((r) => hasPermission(user, r.permission));
  const canInward = hasPermission(user, "STOCK_INWARD_VIEW");
  const canOutward = hasPermission(user, "STOCK_OUTWARD_VIEW");

  const [billingOptions, suppliers, items] = await Promise.all([
    canOutward ? getBillingAddressOptions() : [],
    canInward
      ? prisma.supplier.findMany({ orderBy: { companyName: "asc" }, select: { id: true, companyName: true } })
      : [],
    canInward
      ? prisma.item.findMany({
          where: { isActive: true },
          orderBy: { name: "asc" },
          select: { id: true, name: true, sku: true, itemCode: true },
        })
      : [],
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Excel Reports"
        description="Pick Inward or Outward and a period, choose a report, set its filters, then preview it or download the Excel."
      />
      <ExcelReportsHub
        types={types.map(({ value, label }) => ({ value, label }))}
        reports={reports}
        billingOptions={billingOptions}
        suppliers={suppliers}
        items={items}
      />
    </div>
  );
}
