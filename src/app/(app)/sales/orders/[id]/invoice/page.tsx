import { notFound } from "next/navigation";
import { format } from "date-fns";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth/guard";
import { CompanyLetterhead } from "@/components/shared/company-brand";
import { PrintButton } from "@/components/purchase-orders/print-button";
import { amountInWords, computeInvoiceTotals, invoiceNumberFor } from "@/lib/services/invoice";
import {
  BRAND_BROWN,
  COMPANY_ADDRESS,
  COMPANY_EMAIL,
  COMPANY_GSTIN,
  COMPANY_NAME,
  COMPANY_PHONE,
  COMPANY_STATE,
} from "@/lib/brand";

export const metadata = { title: "Sales Invoice" };

const GRADE_LABELS: Record<string, string> = {
  RAW: "Raw",
  GRADE_A: "Grade A",
  GRADE_B: "Grade B",
  GRADE_C: "Grade C",
  OTHER: "Other",
};

/** Statuses for which the order is confirmed and a tax invoice may be issued. */
const INVOICEABLE = ["APPROVED", "READY_FOR_DISPATCH", "PARTIALLY_FULFILLED", "COMPLETED"];

const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default async function SalesInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("SALES_ORDER_VIEW");
  const { id } = await params;

  const so = await prisma.salesOrder.findUnique({
    where: { id },
    include: {
      customer: true,
      createdBy: { select: { name: true } },
      items: {
        orderBy: { id: "asc" },
        include: { item: { select: { name: true, sku: true, unit: true, hsnCode: true, taxPercent: true } } },
      },
    },
  });
  if (!so) notFound();

  const totals = computeInvoiceTotals(
    so.items.map((line) => ({
      quantity: Number(line.quantity),
      rate: Number(line.rate),
      total: Number(line.total),
      taxPercent: line.item.taxPercent === null ? null : Number(line.item.taxPercent),
    })),
  );

  const isTaxInvoice = INVOICEABLE.includes(so.status);
  const title = so.status === "CANCELLED" ? "Invoice — Cancelled" : isTaxInvoice ? "Tax Invoice" : "Proforma Invoice";
  const invoiceDate = so.deliveryDate ?? so.orderDate;
  const sellerLines = [
    COMPANY_ADDRESS,
    COMPANY_STATE && `State: ${COMPANY_STATE}`,
    COMPANY_GSTIN && `GSTIN: ${COMPANY_GSTIN}`,
    [COMPANY_PHONE && `Phone: ${COMPANY_PHONE}`, COMPANY_EMAIL && `Email: ${COMPANY_EMAIL}`].filter(Boolean).join(" · "),
  ].filter(Boolean);

  return (
    <div className="print-sheet mx-auto max-w-4xl bg-white p-8 text-black print:max-w-none print:p-[12mm] print:[box-decoration-break:clone]">
      <style>{`
        @media print {
          /* Zero page margin leaves the browser no room to print its date/title/URL header and footer. */
          @page { size: A4; margin: 0; }
          aside, header { display: none !important; }
          main { padding: 0 !important; }
        }
      `}</style>

      <div className="mb-4 flex items-center justify-between print:hidden">
        <p className="text-sm text-neutral-600">
          {isTaxInvoice
            ? "Use Print to print or save as PDF."
            : so.status === "CANCELLED"
              ? "This sales order is cancelled — the invoice is for reference only."
              : "This order is not approved yet, so a proforma invoice is shown. It becomes a tax invoice once approved."}
        </p>
        <PrintButton />
      </div>

      <CompanyLetterhead
        title={title}
        documentNumber={invoiceNumberFor(so.soNumber)}
        meta={
          <>
            <p>Invoice Date: {format(invoiceDate, "dd MMM yyyy")}</p>
            <p>Order: {so.soNumber}</p>
          </>
        }
      />

      <div className="mt-5 grid grid-cols-2 gap-6 text-sm">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">Sold By</p>
          <p className="font-semibold">{COMPANY_NAME}</p>
          {sellerLines.map((line) => (
            <p key={line} className="whitespace-pre-line text-neutral-700">
              {line}
            </p>
          ))}
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">Bill To</p>
          <p className="font-semibold">{so.customer.name}</p>
          {so.customer.contactPerson && <p className="text-neutral-700">Attn: {so.customer.contactPerson}</p>}
          {so.customer.address && <p className="whitespace-pre-line text-neutral-700">{so.customer.address}</p>}
          {so.customer.location && <p className="text-neutral-700">{so.customer.location}</p>}
          <p className="text-neutral-700">GSTIN: {so.customer.gstNumber ?? "Unregistered"}</p>
          {so.customer.phone && <p className="text-neutral-700">Phone: {so.customer.phone}</p>}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-4 gap-4 rounded border border-neutral-300 p-3 text-sm">
        <div>
          <p className="text-xs text-neutral-500">Customer Code</p>
          <p className="font-medium">{so.customer.customerCode}</p>
        </div>
        <div>
          <p className="text-xs text-neutral-500">Order Date</p>
          <p className="font-medium">{format(so.orderDate, "dd MMM yyyy")}</p>
        </div>
        <div>
          <p className="text-xs text-neutral-500">Delivery Date</p>
          <p className="font-medium">{so.deliveryDate ? format(so.deliveryDate, "dd MMM yyyy") : "—"}</p>
        </div>
        <div>
          <p className="text-xs text-neutral-500">Prepared By</p>
          <p className="font-medium">{so.createdBy.name}</p>
        </div>
      </div>

      <table className="mt-5 w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-white" style={{ backgroundColor: BRAND_BROWN, printColorAdjust: "exact" }}>
            <th className="px-2 py-1.5">#</th>
            <th className="px-2 py-1.5">Item</th>
            <th className="px-2 py-1.5">HSN</th>
            <th className="px-2 py-1.5 text-right">Qty</th>
            <th className="px-2 py-1.5 text-right">Rate</th>
            <th className="px-2 py-1.5 text-right">Taxable Value</th>
            <th className="px-2 py-1.5 text-right">GST %</th>
            <th className="px-2 py-1.5 text-right">GST Amt</th>
            <th className="px-2 py-1.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {so.items.map((line, i) => {
            const calc = totals.lines[i];
            return (
              <tr key={line.id} className="border-b border-neutral-300 align-top">
                <td className="px-2 py-1.5">{i + 1}</td>
                <td className="px-2 py-1.5">
                  <p className="font-medium">{line.item.name}</p>
                  <p className="text-xs text-neutral-500">
                    {line.item.sku} · {GRADE_LABELS[line.grade] ?? line.grade}
                  </p>
                </td>
                <td className="px-2 py-1.5">{line.item.hsnCode ?? "—"}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">
                  {calc.quantity.toLocaleString("en-IN")} {line.item.unit}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">{money(calc.rate)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{money(calc.taxableValue)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{calc.taxPercent}%</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{money(calc.taxAmount)}</td>
                <td className="px-2 py-1.5 text-right font-medium tabular-nums">{money(calc.lineTotal)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="mt-4 grid grid-cols-2 gap-6 text-sm">
        <div className="space-y-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Amount in Words</p>
            <p className="font-medium">{amountInWords(totals.grandTotal)}</p>
          </div>
          {so.remarks && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Remarks</p>
              <p className="text-neutral-700">{so.remarks}</p>
            </div>
          )}
        </div>
        <table className="w-full text-sm">
          <tbody className="tabular-nums">
            <tr>
              <td className="py-0.5 text-neutral-600">Taxable Value</td>
              <td className="py-0.5 text-right">{money(totals.taxableValue)}</td>
            </tr>
            <tr>
              <td className="py-0.5 text-neutral-600">CGST</td>
              <td className="py-0.5 text-right">{money(totals.cgst)}</td>
            </tr>
            <tr>
              <td className="py-0.5 text-neutral-600">SGST</td>
              <td className="py-0.5 text-right">{money(totals.sgst)}</td>
            </tr>
            {totals.roundOff !== 0 && (
              <tr>
                <td className="py-0.5 text-neutral-600">Round Off</td>
                <td className="py-0.5 text-right">{money(totals.roundOff)}</td>
              </tr>
            )}
            <tr className="border-t-2 border-black text-base font-bold">
              <td className="pt-1.5">Grand Total (₹)</td>
              <td className="pt-1.5 text-right">{money(totals.grandTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-6 border-t border-neutral-300 pt-3 text-xs text-neutral-600">
        <p className="font-semibold text-neutral-700">Terms &amp; Conditions</p>
        <p>1. Goods once sold will not be taken back. Fresh produce must be checked at the time of delivery.</p>
        <p>2. Please report any shortage or damage within 24 hours of delivery.</p>
      </div>

      <div className="mt-14 grid grid-cols-2 gap-6 text-sm">
        <div className="border-t border-neutral-400 pt-2">Customer Signature</div>
        <div className="border-t border-neutral-400 pt-2 text-right">
          For {COMPANY_NAME}
          <br />
          <span className="text-neutral-600">Authorised Signatory</span>
        </div>
      </div>

      <p className="mt-8 text-center text-xs text-neutral-500">This is a computer-generated invoice.</p>
    </div>
  );
}
