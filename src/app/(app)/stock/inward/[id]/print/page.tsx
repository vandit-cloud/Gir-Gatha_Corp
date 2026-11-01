import { notFound } from "next/navigation";
import { format } from "date-fns";
import { requirePermission } from "@/lib/auth/guard";
import { CompanyLetterhead } from "@/components/shared/company-brand";
import { prisma } from "@/lib/prisma";
import { PrintButton } from "@/components/shared/print-button";

export const metadata = { title: "Print Stock Inward" };

export default async function PrintStockInwardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("STOCK_INWARD_PRINT");
  const { id } = await params;

  const inward = await prisma.stockInward.findUnique({
    where: { id },
    include: {
      supplier: true,
      purchaseOrder: true,
      parentInward: { select: { inwardNumber: true } },
      warehouse: true,
      vehicle: true,
      driver: true,
      receivedBy: true,
      items: { include: { item: true }, orderBy: { id: "asc" } },
    },
  });
  if (!inward) notFound();

  return (
    <div className="print-sheet mx-auto max-w-4xl space-y-6 bg-background p-6 text-foreground print:p-[14mm] print:[box-decoration-break:clone]">
      <style>{`
        @media print {
          /* Zero page margin leaves the browser no room to print its date/title/URL header and footer. */
          @page { margin: 0; }
          .no-print { display: none !important; }
          aside, header { display: none !important; }
          main { padding: 0 !important; }
        }
      `}</style>

      <div className="no-print flex justify-end">
        <PrintButton />
      </div>

      <CompanyLetterhead
        title="Stock Inward Receipt"
        size="lg"
        documentNumber={inward.inwardNumber}
        meta={format(inward.date, "dd MMM yyyy")}
      />

      <div className="flex items-start gap-6">
        <section className="grid flex-1 grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs uppercase text-muted-foreground">Supplier</p>
            <p className="font-medium">{inward.supplier?.companyName ?? "—"}</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Warehouse</p>
            <p className="font-medium">{inward.warehouse.name}</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Purchase Order</p>
            <p className="font-medium">{inward.purchaseOrder?.poNumber ?? "—"}</p>
          </div>
          {inward.parentInward && (
            <div className="col-span-2">
              <p className="text-xs uppercase text-muted-foreground">Next Delivery Of</p>
              <p className="font-medium">
                {inward.parentInward.inwardNumber}
                {inward.purchaseOrder && ` · against ${inward.purchaseOrder.poNumber}`}
              </p>
            </div>
          )}
          <div>
            <p className="text-xs uppercase text-muted-foreground">Invoice Number</p>
            <p className="font-medium">{inward.invoiceNumber ?? "—"}</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Vehicle</p>
            <p className="font-medium">{inward.vehicle?.vehicleNumber ?? "—"}</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Driver</p>
            <p className="font-medium">{inward.driver?.fullName ?? "—"}</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Status</p>
            <p className="font-medium">{inward.status}</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Created / Received By</p>
            <p className="font-medium">{inward.receivedBy.name}</p>
          </div>
        </section>

        {/* Left blank for the physical inward stamp at the receiving gate/store. */}
        <div className="flex h-32 w-40 shrink-0 items-start justify-center border border-neutral-500 pt-2 text-sm font-medium">
          Inward Stamp
        </div>
      </div>

      <table className="w-full border-collapse text-center text-sm">
        <thead>
          <tr>
            {["SN", "PO Number", "GRN Number", "Product Code", "Product Desc", "UOM", "Received Qty", "Receiving Date"].map(
              (h) => (
                <th
                  key={h}
                  className={`border border-neutral-400 px-2 py-2 font-semibold ${h === "Received Qty" ? "min-w-28 text-left" : ""}`}
                >
                  {h}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {inward.items.map((line, idx) => (
            <tr key={line.id}>
              <td className="border border-neutral-400 px-2 py-1.5">{idx + 1}</td>
              <td className="border border-neutral-400 px-2 py-1.5">{inward.purchaseOrder?.poNumber ?? "—"}</td>
              <td className="border border-neutral-400 px-2 py-1.5">{inward.inwardNumber}</td>
              <td className="border border-neutral-400 px-2 py-1.5">{line.item.sku}</td>
              <td className="border border-neutral-400 px-2 py-1.5">{line.item.name}</td>
              <td className="border border-neutral-400 px-2 py-1.5 uppercase">{line.unit}</td>
              <td className="border border-neutral-400 px-2 py-1.5 text-left tabular-nums">
                {Number(line.quantity).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}
              </td>
              <td className="border border-neutral-400 px-2 py-1.5">{format(inward.date, "yyyy-MM-dd")}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {inward.remarks && (
        <div className="text-sm">
          <p className="text-xs uppercase text-muted-foreground">Remarks</p>
          <p>{inward.remarks}</p>
        </div>
      )}

      <div className="mt-16 grid grid-cols-2 gap-8 pt-8 text-sm">
        <div className="border-t pt-2">Received By</div>
        <div className="border-t pt-2">Authorized Signatory</div>
      </div>
    </div>
  );
}
