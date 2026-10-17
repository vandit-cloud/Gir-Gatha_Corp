import { describe, expect, it } from "vitest";
import { amountInWords, computeInvoiceTotals, invoiceNumberFor } from "./invoice";

describe("computeInvoiceTotals", () => {
  it("adds GST on top of the line value, split equally into CGST and SGST", () => {
    const t = computeInvoiceTotals([{ quantity: 100, rate: 25, total: 2500, taxPercent: 5 }]);
    expect(t.lines[0]).toMatchObject({ taxableValue: 2500, cgst: 62.5, sgst: 62.5, taxAmount: 125, lineTotal: 2625 });
    expect(t).toMatchObject({ taxableValue: 2500, totalTax: 125, roundOff: 0, grandTotal: 2625 });
  });

  it("treats a missing tax % as zero", () => {
    const t = computeInvoiceTotals([{ quantity: 2, rate: 10, total: 20, taxPercent: null }]);
    expect(t).toMatchObject({ totalTax: 0, grandTotal: 20 });
  });

  it("rounds the grand total to the nearest rupee and reports the round-off", () => {
    const t = computeInvoiceTotals([
      { quantity: 3, rate: 33.33, total: 99.99, taxPercent: 5 },
      { quantity: 1, rate: 10.1, total: 10.1, taxPercent: 12 },
    ]);
    // 99.99 + 5.00 (2.50+2.50) + 10.10 + 1.22 (0.61+0.61) = 116.31
    expect(t.taxableValue).toBe(110.09);
    expect(t.totalTax).toBe(6.22);
    expect(t.grandTotal).toBe(116);
    expect(t.roundOff).toBe(-0.31);
  });
});

describe("invoiceNumberFor", () => {
  it("derives the invoice number from the sales order number", () => {
    expect(invoiceNumberFor("SO-2026-000001")).toBe("INV-2026-000001");
  });
});

describe("amountInWords", () => {
  it.each([
    [0, "Rupees Zero Only"],
    [15, "Rupees Fifteen Only"],
    [6048, "Rupees Six Thousand Forty Eight Only"],
    [100000, "Rupees One Lakh Only"],
    [12345678, "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only"],
    [5760.5, "Rupees Five Thousand Seven Hundred Sixty and Fifty Paise Only"],
  ])("%d → %s", (n, words) => {
    expect(amountInWords(n)).toBe(words);
  });
});
