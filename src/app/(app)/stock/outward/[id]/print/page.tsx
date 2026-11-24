import { notFound } from "next/navigation";
import { format } from "date-fns";
import { formatDateTimeIST } from "@/lib/format-datetime";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/prisma";
import { PrintButton } from "@/components/shared/print-button";
import {
  CHALLAN_ACKNOWLEDGMENT_TITLE,
  CHALLAN_STAMP_BOXES,
  COMPANY_ADDRESS,
  COMPANY_GSTIN,
  COMPANY_NAME,
  COMPANY_STAMP_PATH,
} from "@/lib/brand";

export const metadata = { title: "Print Delivery Challan" };

// Every box on the challan uses the same dark rule so it photocopies cleanly.
const cell = "border border-neutral-800";

export default async function PrintStockOutwardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("STOCK_OUTWARD_PRINT");
  const { id } = await params;

  const outward = await prisma.stockOutward.findUnique({
    where: { id },
    include: {
      vehicle: true,
      driver: true,
      cancelledBy: true,
      items: { include: { item: true }, orderBy: { id: "asc" } },
    },
  });
  if (!outward) notFound();

  const cancelled = outward.status === "CANCELLED";
  const totalQty = outward.items.reduce((sum, i) => sum + Number(i.requestedQty), 0);
  const qty = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 3 });

  const challanDetails: [string, string | null | undefined][] = [
    ["Challan No", outward.outwardNumber],
    ["Order ID", outward.orderReference],
    ["Date", format(outward.date, "dd MMM yyyy")],
    ["Vehicle No", outward.vehicle?.vehicleNumber],
    ["Driver / Mobile", outward.driver ? `${outward.driver.fullName} / ${outward.driver.mobile}` : null],
    ["Seal No", outward.sealNumber],
  ];
  const conditions: [string, string | null | undefined][] = [
    ["Location", outward.location],
    ["Kitchen", outward.kitchen],
    ["Crates", outward.crates?.toString()],
    ["Display Temp", outward.displayTemp],
    ["Set Temp", outward.setTemp],
    ["Departure Temp", outward.departureTemp],
  ];

  return (
    <div className="print-sheet relative mx-auto max-w-4xl space-y-4 bg-background p-6 text-[13px] text-black print:p-[10mm] print:[box-decoration-break:clone]">
      <style>{`
        @media print {
          /* Zero page margin leaves the browser no room to print its date/title/URL header and footer. */
          @page { size: A4; margin: 0; }
          .no-print { display: none !important; }
          aside, header { display: none !important; }
          main { padding: 0 !important; }
        }
      `}</style>

      <div className="no-print flex justify-end">
        <PrintButton />
      </div>

      {cancelled && (
        // Large diagonal stamp across the sheet, so a cancelled challan can't pass for a valid one.
        <div aria-hidden className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden">
          <span
            className="-rotate-[30deg] rounded-lg border-[6px] border-red-600 px-8 py-2 text-[96px] font-extrabold uppercase leading-none tracking-widest text-red-600 opacity-35"
            style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}
          >
            Cancelled
          </span>
        </div>
      )}

      <div className="text-center">
        <p className="text-right text-[10px] font-semibold uppercase tracking-wider">Original Copy</p>
        <p className="text-3xl font-extrabold uppercase tracking-wide">{COMPANY_NAME}</p>
        {COMPANY_ADDRESS && <p className="mt-1 text-sm font-medium uppercase">{COMPANY_ADDRESS}</p>}
        {COMPANY_GSTIN && <p className="text-xs font-semibold">GSTIN : {COMPANY_GSTIN}</p>}
      </div>

      <div className={`${cell} py-2 text-center font-serif text-base font-bold uppercase tracking-wide`}>
        Delivery Challan
      </div>

      {cancelled && (
        <div
          className="border-2 border-red-600 px-3 py-1.5 text-center text-xs font-semibold text-red-700"
          style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}
        >
          CANCELLED
          {outward.cancelledAt && <> on {formatDateTimeIST(outward.cancelledAt)}</>}
          {outward.cancelledBy && <> by {outward.cancelledBy.name}</>}
          {outward.cancelReason && <> · Reason: {outward.cancelReason}</>}
          <span className="font-normal"> · This challan is not valid.</span>
        </div>
      )}

      <div className="grid grid-cols-[1fr_auto] items-start gap-8">
        <div className={cell}>
          <p className={`${cell} border-x-0 border-t-0 px-3 py-1 text-xs font-semibold uppercase`}>Buyer Details</p>
          <div className="space-y-3 px-3 py-2">
            <AddressBlock label="Billing Address" address={outward.billingAddress} />
            <AddressBlock label="Delivery Address" address={outward.deliveryAddress} />
          </div>
        </div>

        <table className={`${cell} w-80 border-collapse`}>
          <thead>
            <tr>
              <th colSpan={2} className={`${cell} px-3 py-1 text-left text-xs font-semibold uppercase`}>
                Challan Details
              </th>
            </tr>
          </thead>
          <tbody>
            {challanDetails.map(([label, value]) => (
              <tr key={label}>
                <td className={`${cell} px-3 py-1 text-xs font-semibold`}>{label}</td>
                <td className={`${cell} px-3 py-1 text-xs`}>{value || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={`${cell} grid grid-cols-6`}>
        {conditions.map(([label, value]) => (
          <div key={label} className="border-r border-neutral-800 px-3 py-1.5 text-xs last:border-r-0">
            <p className="font-medium">{label}</p>
            {/* Empty values leave a short rule to write on. */}
            {value ? <p className="uppercase">{value}</p> : <p className="mt-3 w-16 border-b border-neutral-500" />}
          </div>
        ))}
      </div>

      {/* Fixed layout so Item gets the wide column (as on the client's challan) whatever the cell contents. */}
      <table className={`${cell} w-full table-fixed border-collapse`}>
        <thead>
          <tr>
            {(
              [
                ["Sr", "5%"],
                ["Product Code", "11%"],
                ["Item", "34%"],
                ["UOM", "8%"],
                ["Qty Supplied", "14%"],
                ["Qty Rejected", "11%"],
                ["Remarks", "17%"],
              ] as const
            ).map(([h, width]) => (
              <th
                key={h}
                style={{ width }}
                className={`${cell} px-2 py-1.5 font-semibold ${h === "Qty Supplied" ? "text-left" : "text-center"}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {outward.items.map((line, idx) => (
            <tr key={line.id}>
              <td className={`${cell} px-2 py-1 text-center`}>{idx + 1}</td>
              <td className={`${cell} px-2 py-1 font-medium`}>{line.item.sku}</td>
              <td className={`${cell} px-2 py-1 font-medium`}>{line.item.name}</td>
              <td className={`${cell} px-2 py-1 text-center uppercase`}>{line.unit}</td>
              <td className={`${cell} px-2 py-1 text-left font-medium tabular-nums`}>{qty(Number(line.requestedQty))}</td>
              <td className={`${cell} px-2 py-1`} />
              <td className={`${cell} px-2 py-1`} />
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-bold">
            <td colSpan={4} className={`${cell} px-2 py-1.5 text-center`}>
              Total
            </td>
            <td className={`${cell} px-2 py-1.5 text-left tabular-nums`}>{qty(totalQty)}</td>
            <td className={cell} />
            <td className={cell} />
          </tr>
        </tfoot>
      </table>

      <div className={`${cell} grid grid-cols-[2.4fr_0.6fr_1.2fr]`}>
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th colSpan={2} className="border-b border-neutral-800 px-2 py-1 text-center font-medium uppercase">
                {CHALLAN_ACKNOWLEDGMENT_TITLE}
              </th>
            </tr>
          </thead>
          <tbody className="[&>tr:last-child>td]:border-b-0">
            {["Receiver Name:", "EC / EP No:", "Mob No:", "Receiving Time Temp:"].map((label) => (
              <tr key={label}>
                <td className="w-1/2 border-b border-r border-neutral-800 px-2 py-1.5 font-semibold uppercase">
                  {label}
                </td>
                <td className="border-b border-neutral-800" />
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-end justify-center border-x border-neutral-800 pb-1.5">Sign / Stamp</div>
        <div className="flex flex-col px-3 py-1.5 text-center">
          <p>For {COMPANY_NAME}</p>
          {/* The seal fills whatever space is left between the two lines. It is absolutely positioned so it
              never makes the box taller: the box height comes from the acknowledgment rows, and the stamp
              scales down (object-contain keeps it round) on any page size or layout. */}
          <div className="relative min-h-0 flex-1">
            {/* eslint-disable-next-line @next/next/no-img-element -- plain img prints reliably; no optimisation needed */}
            <img
              src={COMPANY_STAMP_PATH}
              alt={`${COMPANY_NAME} stamp`}
              className="absolute inset-0.5 m-auto h-[calc(100%-4px)] w-[calc(100%-4px)] object-contain"
            />
          </div>
          <p>Authorised Signatory</p>
        </div>
      </div>

      <div className={`${cell} grid h-56 grid-cols-2`}>
        {CHALLAN_STAMP_BOXES.map((label) => (
          <div key={label} className="border-r border-neutral-800 pt-1 text-center last:border-r-0">
            {label}
          </div>
        ))}
      </div>
    </div>
  );
}

/** "Label: <name>" on the first line (bold), then the rest of the address as typed. */
function AddressBlock({ label, address }: { label: string; address: string | null }) {
  const [name, ...rest] = (address ?? "").split("\n");
  return (
    <div className="text-xs">
      <p>
        <span className="font-semibold">{label} : </span>
        <span className="font-semibold">{name}</span>
      </p>
      {rest.length > 0 && <p className="whitespace-pre-line">{rest.join("\n")}</p>}
    </div>
  );
}
