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
import { groupLinesByLocation, summariseItemsByLocation, type LocationGroup } from "@/lib/outward-locations";

export const metadata = { title: "Print Delivery Challan" };

// Every box on the challan uses the same dark rule so it photocopies cleanly.
const cell = "border border-neutral-800";

const qty = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
/** Rounds away float drift (quantities are stored with 3 decimals). */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

// Fixed widths so Item gets the wide column (as on the client's challan) and every location's
// table lines up with the next one and with the final total.
const COLUMNS = [
  ["Sr", "5%"],
  ["Product Code", "11%"],
  ["Item", "34%"],
  ["UOM", "8%"],
  ["Qty Supplied", "14%"],
  ["Qty Rejected", "11%"],
  ["Remarks", "17%"],
] as const;

function Columns() {
  return (
    <colgroup>
      {COLUMNS.map(([h, width]) => (
        <col key={h} style={{ width }} />
      ))}
    </colgroup>
  );
}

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
  const totalQty = round3(outward.items.reduce((sum, i) => sum + Number(i.requestedQty), 0));
  // One box per location (in the order first used, lines without a location last). A challan
  // where no line has a location prints a single table, as before.
  const groups = groupLinesByLocation(outward.items);
  const byLocation = groups.some((g) => g.location);

  const challanDetails: [string, string | null | undefined][] = [
    ["Challan No", outward.outwardNumber],
    ["Order ID", outward.orderReference],
    ["Date", format(outward.date, "dd MMM yyyy")],
    ["Vehicle No", outward.vehicle?.vehicleNumber],
    ["Driver / Mobile", outward.driver ? `${outward.driver.fullName} / ${outward.driver.mobile}` : null],
    ["Seal No", outward.sealNumber],
  ];
  const conditions: [string, string | null | undefined][] = [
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

      <div className={`${cell} grid grid-cols-5`}>
        {conditions.map(([label, value]) => (
          <div key={label} className="border-r border-neutral-800 px-3 py-1.5 text-xs last:border-r-0">
            <p className="font-medium">{label}</p>
            {/* Empty values leave a short rule to write on. */}
            {value ? <p className="uppercase">{value}</p> : <p className="mt-3 w-16 border-b border-neutral-500" />}
          </div>
        ))}
      </div>

      {byLocation ? (
        <div className="space-y-2">
          {groups.map((group) => (
            <LinesTable
              key={group.location ?? ""}
              location={group.location ?? "—"}
              lines={group.lines}
              footerLabel="Subtotal"
            />
          ))}
          {/* One total for every location, under the same columns. */}
          <table className={`${cell} w-full table-fixed border-collapse`}>
            <Columns />
            <tbody>
              <tr className="font-bold">
                <td colSpan={4} className={`${cell} px-2 py-1.5 text-center`}>
                  Total (all locations)
                </td>
                <td className={`${cell} px-2 py-1.5 text-left tabular-nums`}>{qty(totalQty)}</td>
                <td className={cell} />
                <td className={cell} />
              </tr>
            </tbody>
          </table>
          {/* Two or more locations (and Summary ticked on the outward): each item once, with what went to each location and its total. */}
          {groups.length > 1 && outward.showSummary && <SummaryTable groups={groups} />}
        </div>
      ) : (
        <LinesTable lines={outward.items} footerLabel="Total" />
      )}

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

type PrintLine = {
  id: string;
  unit: string;
  requestedQty: { toString(): string };
  item: { sku: string; name: string };
};

/**
 * The item table: an optional "Location : X" box, the heading row, the lines numbered from 1,
 * and a subtotal (or total) row. The location and heading rows repeat if the table runs onto
 * another page; the subtotal prints once, at the end.
 */
function LinesTable({ location, lines, footerLabel }: { location?: string; lines: PrintLine[]; footerLabel: string }) {
  const sum = round3(lines.reduce((s, l) => s + Number(l.requestedQty), 0));
  return (
    <table className={`${cell} w-full table-fixed border-collapse`}>
      <Columns />
      <thead>
        {location !== undefined && (
          <tr>
            <th colSpan={COLUMNS.length} className={`${cell} px-3 py-1.5 text-left font-semibold`}>
              Location : <span className="uppercase">{location}</span>
            </th>
          </tr>
        )}
        <tr>
          {COLUMNS.map(([h]) => (
            <th key={h} className={`${cell} px-2 py-1.5 font-semibold ${h === "Qty Supplied" ? "text-left" : "text-center"}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lines.map((line, idx) => (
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
        {/* A body row, not <tfoot>: browsers repeat a footer on every printed page. */}
        <tr className="font-bold">
          <td colSpan={4} className={`${cell} px-2 py-1.5 text-center`}>
            {footerLabel}
          </td>
          <td className={`${cell} px-2 py-1.5 text-left tabular-nums`}>{qty(sum)}</td>
          <td className={cell} />
          <td className={cell} />
        </tr>
      </tbody>
    </table>
  );
}

/**
 * Summary under the location boxes: each item once (Sr, Product Code, Item, UOM) with its Total
 * across all locations, then a total row.
 */
function SummaryTable({ groups }: { groups: LocationGroup<PrintLine & { itemId: string }>[] }) {
  const rows = summariseItemsByLocation(groups);
  const grandTotal = round3(rows.reduce((s, r) => s + r.total, 0));
  const th = `${cell} px-2 py-1.5 font-semibold`;
  return (
    <table className={`${cell} w-full table-fixed border-collapse`}>
      <colgroup>
        <col style={{ width: "5%" }} />
        <col style={{ width: "11%" }} />
        <col />
        <col style={{ width: "8%" }} />
        <col style={{ width: "14%" }} />
      </colgroup>
      <thead>
        <tr>
          <th colSpan={5} className={`${cell} px-3 py-1.5 text-left font-semibold`}>
            Summary
          </th>
        </tr>
        <tr>
          <th className={`${th} text-center`}>Sr</th>
          <th className={`${th} text-center`}>Product Code</th>
          <th className={`${th} text-center`}>Item</th>
          <th className={`${th} text-center`}>UOM</th>
          <th className={`${th} text-left`}>Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, idx) => (
          <tr key={`${row.line.itemId}|${row.unit}`}>
            <td className={`${cell} px-2 py-1 text-center`}>{idx + 1}</td>
            <td className={`${cell} px-2 py-1 font-medium`}>{row.line.item.sku}</td>
            <td className={`${cell} px-2 py-1 font-medium`}>{row.line.item.name}</td>
            <td className={`${cell} px-2 py-1 text-center uppercase`}>{row.unit}</td>
            <td className={`${cell} px-2 py-1 text-left font-bold tabular-nums`}>{qty(row.total)}</td>
          </tr>
        ))}
        <tr className="font-bold">
          <td colSpan={4} className={`${cell} px-2 py-1.5 text-center`}>
            Total
          </td>
          <td className={`${cell} px-2 py-1.5 text-left tabular-nums`}>{qty(grandTotal)}</td>
        </tr>
      </tbody>
    </table>
  );
}
