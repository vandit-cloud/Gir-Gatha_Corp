import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { format, parseISO } from "date-fns";
import { requirePermission } from "@/lib/auth/guard";
import { writeAuditLog } from "@/lib/audit";
import { COMPANY_NAME } from "@/lib/brand";
import { addLetterhead, fileResponseHeaders } from "@/lib/services/export";
import { fileSafe } from "@/lib/services/inward-vendor-summary";
import { billingLabel, getOutwardSummary, parseBilling } from "@/lib/services/outward-summary";

/** Whole numbers as "1,035", fractions as "72.5" (a single "#,##0.###" would show "1,035."). */
const qtyFormat = (value: unknown) => (Number.isInteger(value) ? "#,##0" : "#,##0.###");
/** For cells Excel recalculates (the value isn't known here): "General" shows 18 and 17.5 cleanly. */
const NUM = "General";
/** Light yellow: the cell the client types into. */
const inputFill: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF8DC" } };

/**
 * Outward Summary as an Excel record: letterhead, period details, then one section per item
 * listing every issued outward, a blank Rejected Qty column, and a TOTAL row.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requirePermission("STOCK_OUTWARD_VIEW");
    const sp = request.nextUrl.searchParams;
    const filters = {
      from: sp.get("from") ?? undefined,
      to: sp.get("to") ?? undefined,
      billing: parseBilling(sp.getAll("billing")),
    };
    const result = await getOutwardSummary(filters);
    if (!result.ok) {
      return new Response(JSON.stringify({ error: result.error }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    const s = result.data;
    const period = `${format(parseISO(s.from), "dd MMM yyyy")} – ${format(parseISO(s.to), "dd MMM yyyy")}`;

    const workbook = new ExcelJS.Workbook();
    workbook.company = COMPANY_NAME;
    const sheet = workbook.addWorksheet("Outward Summary");
    await addLetterhead(workbook, sheet, "Outward Summary (Stock Outward)");

    // Rows 1-3 are the letterhead; details start at row 5.
    const details: [string, string][] = [
      ["Period", period],
      ["Billing address", billingLabel(s.billing)],
      ["Outwards", String(s.outwards)],
      ["Counted", "Issued outwards only"],
      ["Rejected", "Type in the yellow Rejected Qty cells; Qty and TOTAL update automatically"],
    ];
    sheet.addRow([]);
    for (const [label, value] of details) {
      const row = sheet.addRow([label, value]);
      row.getCell(1).font = { bold: true };
    }

    const fill: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EDE4" } };
    const thin: ExcelJS.Border = { style: "thin", color: { argb: "FFBFBFBF" } };
    const box: Partial<ExcelJS.Borders> = { top: thin, bottom: thin, left: thin, right: thin };

    if (s.sections.length === 0) {
      sheet.addRow([]);
      sheet.addRow(["No issued outwards in this period."]);
    }

    for (const section of s.sections) {
      sheet.addRow([]);
      sheet.addRow([`${section.itemName} (${section.itemCode}) · ${section.unit}`]).font = { bold: true, size: 12 };

      // E = Qty Sent (fixed), F = Rejected Qty (typed by the client), G = Qty = E - F (formula),
      // so typing a rejection updates that row's Qty and the TOTAL row by itself in Excel.
      const header = sheet.addRow([
        "Outward No",
        "Date",
        "Location / Kitchen",
        "Billing Address",
        `Qty Sent (${section.unit})`,
        "Rejected Qty",
        `Qty (${section.unit})`,
      ]);
      header.font = { bold: true };
      header.eachCell((cell) => {
        cell.fill = fill;
        cell.border = box;
      });

      const firstRow = header.number + 1;
      for (const r of section.rows) {
        const row = sheet.addRow([
          r.outwardNumber,
          format(r.date, "dd MMM yyyy"),
          r.locationKitchen,
          r.billingAddress ?? "",
          r.qty,
          null, // typed by the client
          null,
        ]);
        const n = row.number;
        row.getCell(7).value = { formula: `E${n}-F${n}`, result: r.qty };
        row.getCell(4).alignment = { wrapText: true, vertical: "top" };
        row.getCell(5).numFmt = qtyFormat(r.qty);
        row.getCell(6).numFmt = NUM;
        row.getCell(7).numFmt = NUM;
        row.getCell(6).fill = inputFill;
        row.getCell(7).font = { bold: true };
        // Only a number from 0 up to what was sent. A "custom" rule, because ExcelJS turns a
        // cell reference in a "decimal" rule's limits into NaN.
        row.getCell(6).dataValidation = {
          type: "custom",
          allowBlank: true,
          formulae: [`AND(ISNUMBER(F${n}),F${n}>=0,F${n}<=E${n})`],
          showErrorMessage: true,
          errorTitle: "Rejected Qty",
          error: "Enter a number from 0 up to the Qty Sent.",
        };
        for (let c = 1; c <= 7; c++) row.getCell(c).border = box;
      }
      const lastRow = firstRow + section.rows.length - 1;

      const total = sheet.addRow([
        "TOTAL",
        `${section.rows.length} ${section.rows.length === 1 ? "outward" : "outwards"}`,
        "",
        "",
        { formula: `SUM(E${firstRow}:E${lastRow})`, result: section.total },
        { formula: `SUM(F${firstRow}:F${lastRow})`, result: 0 },
        { formula: `SUM(G${firstRow}:G${lastRow})`, result: section.total },
      ]);
      total.font = { bold: true };
      const unitFmt = `${NUM} "${section.unit}"`;
      [5, 6, 7].forEach((c) => (total.getCell(c).numFmt = unitFmt));
      for (let c = 1; c <= 7; c++) total.getCell(c).border = { ...box, top: { style: "double" } };
    }

    [16, 14, 24, 40, 14, 14, 14].forEach((width, i) => (sheet.getColumn(i + 1).width = width));

    await writeAuditLog({
      userId: user.id,
      action: "EXPORT",
      entityType: "Report:outward-summary",
      newValues: { ...filters, rowCount: s.sections.reduce((n, sec) => n + sec.rows.length, 0) },
    });

    const fileName = `Outward-Summary_${s.billing.length ? fileSafe(billingLabel(s.billing)) + "_" : ""}${format(parseISO(s.from), "dd-MMM-yyyy")}_to_${format(parseISO(s.to), "dd-MMM-yyyy")}.xlsx`;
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
