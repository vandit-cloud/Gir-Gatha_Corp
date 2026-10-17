/**
 * Sales invoice calculations (pure — no database access).
 *
 * The invoice is rendered from a sales order: each line's taxable value is the
 * order line total (qty × rate) and GST is added on top at the item master's
 * tax %. GST is split equally into CGST + SGST (intra-state supply). The grand
 * total is rounded to the nearest rupee with the difference shown as round-off.
 */

export type InvoiceLineInput = {
  quantity: number;
  rate: number;
  /** Line value before tax (qty × rate), as stored on the sales order line. */
  total: number;
  taxPercent: number | null;
};

export type InvoiceLine = InvoiceLineInput & {
  taxPercent: number;
  taxableValue: number;
  taxAmount: number;
  cgst: number;
  sgst: number;
  lineTotal: number;
};

export type InvoiceTotals = {
  lines: InvoiceLine[];
  taxableValue: number;
  cgst: number;
  sgst: number;
  totalTax: number;
  roundOff: number;
  grandTotal: number;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function computeInvoiceTotals(inputs: InvoiceLineInput[]): InvoiceTotals {
  const lines = inputs.map((line) => {
    const taxPercent = line.taxPercent ?? 0;
    const taxableValue = round2(line.total);
    const cgst = round2((taxableValue * taxPercent) / 200);
    const sgst = cgst;
    const taxAmount = round2(cgst + sgst);
    return { ...line, taxPercent, taxableValue, taxAmount, cgst, sgst, lineTotal: round2(taxableValue + taxAmount) };
  });

  const taxableValue = round2(lines.reduce((s, l) => s + l.taxableValue, 0));
  const cgst = round2(lines.reduce((s, l) => s + l.cgst, 0));
  const sgst = round2(lines.reduce((s, l) => s + l.sgst, 0));
  const totalTax = round2(cgst + sgst);
  const exact = round2(taxableValue + totalTax);
  const grandTotal = Math.round(exact);
  return { lines, taxableValue, cgst, sgst, totalTax, roundOff: round2(grandTotal - exact), grandTotal };
}

/** "SO-2026-000001" → "INV-2026-000001". */
export function invoiceNumberFor(soNumber: string): string {
  return soNumber.replace(/^SO-/, "INV-");
}

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n];
  return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" ");
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return [hundreds ? `${ONES[hundreds]} Hundred` : "", rest ? belowHundred(rest) : ""].filter(Boolean).join(" ");
}

/** Whole number in words using the Indian system (Thousand, Lakh, Crore). */
function integerToWords(n: number): string {
  if (n === 0) return "Zero";
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  return [
    crore ? `${integerToWords(crore)} Crore` : "",
    lakh ? `${belowHundred(lakh)} Lakh` : "",
    thousand ? `${belowHundred(thousand)} Thousand` : "",
    rest ? belowThousand(rest) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** 5760.5 → "Rupees Five Thousand Seven Hundred Sixty and Fifty Paise Only". */
export function amountInWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  const words = `Rupees ${integerToWords(rupees)}`;
  return paise ? `${words} and ${belowHundred(paise)} Paise Only` : `${words} Only`;
}
