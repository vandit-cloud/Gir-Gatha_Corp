import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { format, parseISO } from "date-fns";
import { requirePermission } from "@/lib/auth/guard";
import { writeAuditLog } from "@/lib/audit";
import { COMPANY_NAME } from "@/lib/brand";
import { addLetterhead, fileResponseHeaders } from "@/lib/services/export";
import { fileSafe, getVendorSummary, parseItemIds } from "@/lib/services/inward-vendor-summary";

/** Whole numbers as "1,035", fractions as "72.5" (a single "#,##0.###" would show "1,035."). */
const qtyFormat = (value: unknown) => (Number.isInteger(value) ? "#,##0" : "#,##0.###");

/** Vendor Summary as an Excel record: letterhead, period details, totals by item, then every delivery. */
export async function GET(request: NextRequest) {
  try {
    const user = await requirePermission("STOCK_INWARD_VIEW");
    const sp = request.nextUrl.searchParams;
    const filters = {
      supplierId: sp.get("supplierId") ?? undefined,
      itemIds: parseItemIds(sp.get("items"), sp.get("itemId")),
      from: sp.get("from") ?? undefined,
      to: sp.get("to") ?? undefined,
    };
    const result = await getVendorSummary(filters);
    if (!result.ok) {
      return new Response(JSON.stringify({ error: result.error }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    const s = result.data;
    // Grand totals only where two or more items share a unit (see the page).
    const grandTotals = s.unitTotals.filter((u) => u.items > 1);
    const period = `${format(parseISO(s.from), "dd MMM yyyy")} – ${format(parseISO(s.to), "dd MMM yyyy")}`;

    const workbook = new ExcelJS.Workbook();
    workbook.company = COMPANY_NAME;
    const sheet = workbook.addWorksheet("Vendor Summary");
    await addLetterhead(workbook, sheet, "Vendor Summary (Stock Inward)");

    // Rows 1-3 are the letterhead; details start at row 5.
    const details: [string, string][] = [
      ["Vendor", s.supplierName],
      ["Items", s.itemNames.length ? s.itemNames.join(", ") : "All items"],
      ["Period", period],
      ["Deliveries", String(s.deliveries)],
      ["Counted", "Received inwards only"],
    ];
    sheet.addRow([]);
    for (const [label, value] of details) {
      const row = sheet.addRow([label, value]);
      row.getCell(1).font = { bold: true };
    }

    const fill: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EDE4" } };
    const header = (labels: string[]) => {
      const row = sheet.addRow(labels);
      row.font = { bold: true };
      row.eachCell((cell) => {
        cell.fill = fill;
        cell.border = { bottom: { style: "thin" } };
      });
    };
    const numberCells = (row: ExcelJS.Row, cols: number[]) =>
      cols.forEach((c) => (row.getCell(c).numFmt = qtyFormat(row.getCell(c).value)));

    // Totals by item
    sheet.addRow([]);
    sheet.addRow(["TOTALS BY ITEM"]).font = { bold: true, size: 12 };
    header(["Item", "Deliveries", "Delivered", "Wastage", "Received", "Unit"]);
    for (const t of s.totals) {
      const row = sheet.addRow([t.itemName, t.deliveries, t.delivered, t.wastage, t.received, t.unit]);
      row.font = { bold: true };
      numberCells(row, [3, 4, 5]);
    }
    for (const u of grandTotals) {
      const row = sheet.addRow([
        `GRAND TOTAL (${u.unit}) · ${u.items} ${u.items === 1 ? "item" : "items"}`,
        u.deliveries,
        u.delivered,
        u.wastage,
        u.received,
        u.unit,
      ]);
      row.font = { bold: true };
      row.eachCell((cell) => (cell.border = { top: { style: "double" } }));
      numberCells(row, [3, 4, 5]);
    }

    // Every delivery, closed by a TOTAL row per item
    sheet.addRow([]);
    sheet.addRow(["EVERY DELIVERY"]).font = { bold: true, size: 12 };
    header(["Date", "Inward #", "PO #", "Invoice #", "Item", "Delivered", "Wastage", "Received", "Unit", "Warehouse"]);
    for (const l of s.lines) {
      const row = sheet.addRow([
        format(l.date, "dd MMM yyyy"),
        l.inwardNumber,
        l.poNumber ?? "",
        l.invoiceNumber ?? "",
        l.itemName,
        l.delivered,
        l.wastage,
        l.received,
        l.unit,
        l.warehouse,
      ]);
      numberCells(row, [6, 7, 8]);
    }
    for (const t of s.totals) {
      const row = sheet.addRow([
        "TOTAL",
        `${t.deliveries} ${t.deliveries === 1 ? "delivery" : "deliveries"}`,
        "",
        "",
        t.itemName,
        t.delivered,
        t.wastage,
        t.received,
        t.unit,
        "",
      ]);
      row.font = { bold: true };
      row.eachCell((cell) => (cell.border = { top: { style: "thin" } }));
      numberCells(row, [6, 7, 8]);
    }
    for (const u of grandTotals) {
      const row = sheet.addRow([
        `GRAND TOTAL (${u.unit})`,
        `${u.deliveries} ${u.deliveries === 1 ? "delivery" : "deliveries"}`,
        "",
        "",
        `${u.items} ${u.items === 1 ? "item" : "items"}`,
        u.delivered,
        u.wastage,
        u.received,
        u.unit,
        "",
      ]);
      row.font = { bold: true };
      row.eachCell((cell) => (cell.border = { top: { style: "double" } }));
      numberCells(row, [6, 7, 8]);
    }

    [14, 20, 16, 14, 22, 12, 12, 12, 8, 24].forEach((width, i) => (sheet.getColumn(i + 1).width = width));

    await writeAuditLog({
      userId: user.id,
      action: "EXPORT",
      entityType: "Report:inward-vendor-summary",
      newValues: { ...filters, rowCount: s.lines.length },
    });

    const fileName = `${fileSafe(s.supplierName)}_${fileSafe(s.itemNames.length === 1 ? s.itemNames[0] : s.itemNames.length ? `${s.itemNames.length}-items` : "All-items")}_${format(parseISO(s.from), "dd-MMM-yyyy")}_to_${format(parseISO(s.to), "dd-MMM-yyyy")}.xlsx`;
    const buffer = await workbook.xlsx.writeBuffer();
    return new Response(new Uint8Array(buffer), {
      headers: fileResponseHeaders(fileName, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    });
  } catch (error) {
    unstable_rethrow(error); // let a 403 from requirePermission through
    const message = error instanceof Error ? error.message : "Export failed.";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
}
