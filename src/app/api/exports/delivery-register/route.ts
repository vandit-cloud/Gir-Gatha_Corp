import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { format, parseISO } from "date-fns";
import { requirePermission } from "@/lib/auth/guard";
import { writeAuditLog } from "@/lib/audit";
import { COMPANY_NAME } from "@/lib/brand";
import { addLetterhead, fileResponseHeaders } from "@/lib/services/export";
import { fileSafe } from "@/lib/services/inward-vendor-summary";
import { billingLabel, parseBilling } from "@/lib/services/outward-summary";
import { getDeliveryRegister } from "@/lib/services/delivery-register";

const COLUMNS = 9;
const WIDTHS = [7, 18, 13, 30, 26, 18, 18, 18, 18];

/**
 * Delivery Register as an Excel record: letterhead, period details, then one row per issued
 * outward under a two-row header (OUTWARD / INWARD merged over Officer + Driver). The four
 * Officer / Driver columns are left blank for the client; rows are tall enough to write in
 * when printed, and the page is set up landscape, one page wide, header repeated.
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
    const result = await getDeliveryRegister(filters);
    if (!result.ok) {
      return new Response(JSON.stringify({ error: result.error }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    const r = result.data;
    const period = `${format(parseISO(r.from), "dd MMM yyyy")} – ${format(parseISO(r.to), "dd MMM yyyy")}`;

    const workbook = new ExcelJS.Workbook();
    workbook.company = COMPANY_NAME;
    const sheet = workbook.addWorksheet("Delivery Register");
    await addLetterhead(workbook, sheet, "Delivery Register (Stock Outward)");

    // Rows 1-3 are the letterhead; details start at row 5.
    sheet.addRow([]);
    const details: [string, string][] = [
      ["Period", period],
      ["Billing address", billingLabel(r.billing)],
      ["Outwards", String(r.rows.length)],
      ["Counted", "Issued outwards only"],
    ];
    for (const [label, value] of details) {
      const row = sheet.addRow([label, value]);
      row.getCell(1).font = { bold: true };
      sheet.mergeCells(row.number, 2, row.number, 5);
    }
    sheet.addRow([]);

    const fill: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EDE4" } };
    const thin: ExcelJS.Border = { style: "thin", color: { argb: "FF8C8C8C" } };
    const box: Partial<ExcelJS.Borders> = { top: thin, bottom: thin, left: thin, right: thin };
    const center: Partial<ExcelJS.Alignment> = { horizontal: "center", vertical: "middle", wrapText: true };

    // Two-row header: the first five titles span both rows; OUTWARD and INWARD sit over their
    // Officer + Driver pair.
    const top = sheet.addRow(["Sr No.", "Outward No.", "Date", "Billing Address", "Location / Kitchen", "OUTWARD", "", "INWARD", ""]);
    const sub = sheet.addRow(["", "", "", "", "", "Officer", "Driver", "Officer", "Driver"]);
    for (let c = 1; c <= 5; c++) sheet.mergeCells(top.number, c, sub.number, c);
    sheet.mergeCells(top.number, 6, top.number, 7);
    sheet.mergeCells(top.number, 8, top.number, 9);
    for (const row of [top, sub]) {
      row.height = 20;
      for (let c = 1; c <= COLUMNS; c++) {
        const cell = row.getCell(c);
        cell.font = { bold: true };
        cell.fill = fill;
        cell.border = box;
        cell.alignment = center;
      }
    }

    if (r.rows.length === 0) {
      const row = sheet.addRow(["No issued outwards in this period."]);
      sheet.mergeCells(row.number, 1, row.number, COLUMNS);
    }

    for (const d of r.rows) {
      const row = sheet.addRow([
        d.sr,
        d.outwardNumber,
        format(d.date, "dd MMM yyyy"),
        d.billingName,
        d.locationKitchen,
        null, // Outward Officer (filled in by the client)
        null, // Outward Driver
        null, // Inward Officer
        null, // Inward Driver
      ]);
      row.height = 24; // room to write by hand once printed
      for (let c = 1; c <= COLUMNS; c++) {
        const cell = row.getCell(c);
        cell.border = box;
        cell.alignment = { vertical: "middle", wrapText: c === 4 || c === 5 };
      }
      row.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
    }

    WIDTHS.forEach((width, i) => (sheet.getColumn(i + 1).width = width));
    sheet.views = [{ state: "frozen", ySplit: sub.number }];
    sheet.pageSetup = {
      orientation: "landscape",
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `${top.number}:${sub.number}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    };

    await writeAuditLog({
      userId: user.id,
      action: "EXPORT",
      entityType: "Report:delivery-register",
      newValues: { ...filters, rowCount: r.rows.length },
    });

    const fileName = `Delivery-Register_${r.billing.length ? fileSafe(billingLabel(r.billing)) + "_" : ""}${format(parseISO(r.from), "dd-MMM-yyyy")}_to_${format(parseISO(r.to), "dd-MMM-yyyy")}.xlsx`;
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
