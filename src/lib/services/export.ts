import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { format } from "date-fns";
import { BRAND_BROWN, BRAND_GOLD, COMPANY_LOGO_PATH, COMPANY_NAME } from "@/lib/brand";

function csvEscape(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvEscape).join(",")];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(","));
  }
  return lines.join("\r\n");
}

async function readLogo(): Promise<Buffer | null> {
  try {
    return await readFile(path.join(process.cwd(), "public", COMPANY_LOGO_PATH));
  } catch {
    return null; // Export still works without the logo.
  }
}

/** Company letterhead (logo + name + report title + timestamp) in rows 1-4; the data table starts at row 5. */
export async function addLetterhead(workbook: ExcelJS.Workbook, sheet: ExcelJS.Worksheet, title: string) {
  const logo = await readLogo();
  const textCol = logo ? 2 : 1;
  const argb = (hex: string) => `FF${hex.slice(1)}`;

  sheet.getCell(1, textCol).value = COMPANY_NAME.toUpperCase();
  sheet.getCell(1, textCol).font = { bold: true, size: 16, color: { argb: argb(BRAND_BROWN) } };
  sheet.getCell(2, textCol).value = title;
  sheet.getCell(2, textCol).font = { bold: true, size: 12, color: { argb: argb(BRAND_GOLD) } };
  sheet.getCell(3, textCol).value = `Generated: ${format(new Date(), "dd MMM yyyy, HH:mm")}`;
  sheet.getCell(3, textCol).font = { size: 10, color: { argb: "FF6B6B6B" } };
  for (const r of [1, 2, 3]) sheet.getRow(r).height = 22;

  if (logo) {
    const imageId = workbook.addImage({ buffer: logo as unknown as ExcelJS.Buffer, extension: "png" });
    sheet.addImage(imageId, { tl: { col: 0.15, row: 0.1 }, ext: { width: 80, height: 80 } });
  }
}

export async function buildExcelBuffer(params: {
  sheetName: string;
  headers: string[];
  rows: unknown[][];
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.company = COMPANY_NAME;
  const sheet = workbook.addWorksheet(params.sheetName);
  await addLetterhead(workbook, sheet, params.sheetName);
  sheet.addRow([]);
  const headerRow = sheet.addRow(params.headers);
  headerRow.font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: headerRow.number }];
  for (const row of params.rows) {
    sheet.addRow(row);
  }
  sheet.columns.forEach((col) => {
    col.width = 18;
  });
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function fileResponseHeaders(filename: string, mimeType: string) {
  return {
    "Content-Type": mimeType,
    "Content-Disposition": `attachment; filename="${filename}"`,
  };
}
