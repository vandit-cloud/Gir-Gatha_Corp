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
import { groupLinesByItem, groupLinesByLocation, type ItemGroup } from "@/lib/outward-locations";

export const metadata = { title: "Print Delivery Challan" };

// Every box on the challan uses the same dark rule so it photocopies cleanly.
const cell = "border border-neutral-800";

const qty = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
/** Rounds away float drift (quantities are stored with 3 decimals). */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

// Preferred widths in px. Item and Location have none: they take the rest of the sheet and grow
// with the names on the challan, and the other columns narrow down when a name needs the room.
const COLUMNS: readonly [heading: string, width?: number][] = [
  ["Sr", 36],
  ["Product Code", 72],
  ["Item"],
  ["UOM", 48],
  ["Qty Supplied", 100],
  ["Location"],
  ["Qty Rejected", 76],
  ["Remarks", 96],
];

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
  // One block per item, holding its lines from every location. When no item is on more than one
  // line there is nothing to group, so all lines share a single block.
  const itemGroups = groupLinesByItem(outward.items);
  const byItem = itemGroups.some((g) => g.lines.length > 1);
  const locationCount = groupLinesByLocation(outward.items).length;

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
          /* visible: a clipped <main> would cut off the end of a challan that runs onto more pages. */
          main { padding: 0 !important; overflow: visible !important; }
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

      <div className="space-y-2">
        <LinesTable groups={byItem ? itemGroups.map((g) => g.lines) : [outward.items]} />
        {/* Two or more locations (and Summary ticked on the outward): each item once, with its total. */}
        {locationCount > 1 && outward.showSummary && <SummaryTable groups={itemGroups} />}
      </div>

      <div className={`${cell} grid break-inside-avoid grid-cols-[2.4fr_0.6fr_1.2fr]`}>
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

      <div className={`${cell} grid h-56 break-inside-avoid grid-cols-2`}>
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
  location: string | null;
  requestedQty: { toString(): string };
  item: { sku: string; name: string };
};

/**
 * Text size and wrapping for the item lines. Names stay on one line; when the longest item name
 * and location together are too long for an A4 sheet the text gets smaller, and only names that
 * still can't fit are allowed to wrap (otherwise Remarks would be cut off at the paper's edge).
 */
function nameFit(lines: PrintLine[]) {
  const longest = (texts: string[]) => Math.max(0, ...texts.map((t) => t.length));
  const chars = longest(lines.map((l) => l.item.name)) + longest(lines.map((l) => l.location ?? ""));
  if (chars <= 50) return "[&_.name]:whitespace-nowrap";
  if (chars <= 64) return "text-[11px] [&_.name]:whitespace-nowrap";
  return "text-[11px] [&_.name]:break-words";
}

/**
 * The item lines, one boxed block per group with its own subtotal; Sr runs on from block to block.
 * It is a single table with gaps, so the columns fit the longest names and still line up. Only the
 * first block shows the headings: the others keep that row blank, as the client asked.
 */
function LinesTable({ groups }: { groups: PrintLine[][] }) {
  const startSr = groups.map((_, i) => 1 + groups.slice(0, i).reduce((n, g) => n + g.length, 0));
  const headingCell = (h: string) =>
    `${cell} px-2 py-1.5 font-semibold ${h === "Qty Supplied" ? "text-left" : "text-center"}`;
  return (
    <table className={`w-full border-collapse ${nameFit(groups.flat())}`}>
      <colgroup>
        {COLUMNS.map(([h, width]) => (
          <col key={h} style={{ width }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {COLUMNS.map(([h]) => (
            <th key={h} className={headingCell(h)}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      {groups.map((lines, groupIdx) => (
        <tbody key={lines[0].id} className="[&>tr]:break-inside-avoid">
          {groupIdx > 0 && (
            <>
              <tr aria-hidden className="break-after-avoid">
                <td colSpan={COLUMNS.length} className="h-2 p-0" />
              </tr>
              <tr aria-hidden className="break-after-avoid">
                {COLUMNS.map(([h]) => (
                  // The hidden text keeps this row exactly as tall as the real headings.
                  <td key={h} className={headingCell(h)}>
                    <span className="invisible">{h}</span>
                  </td>
                ))}
              </tr>
            </>
          )}
          {lines.map((line, idx) => (
            <tr key={line.id}>
              <td className={`${cell} px-2 py-1 text-center`}>{startSr[groupIdx] + idx}</td>
              <td className={`${cell} px-2 py-1 font-medium`}>{line.item.sku}</td>
              <td className={`${cell} name px-2 py-1 font-medium`}>{line.item.name}</td>
              <td className={`${cell} px-2 py-1 text-center uppercase`}>{line.unit}</td>
              <td className={`${cell} px-2 py-1 text-left font-medium tabular-nums`}>{qty(Number(line.requestedQty))}</td>
              <td className={`${cell} name px-2 py-1`}>{line.location}</td>
              <td className={`${cell} px-2 py-1`} />
              <td className={`${cell} px-2 py-1`} />
            </tr>
          ))}
          {/* A body row, not <tfoot>: browsers repeat a footer on every printed page. */}
          <tr className="font-bold">
            <td colSpan={4} className={`${cell} px-2 py-1.5 text-center`}>
              Subtotal
            </td>
            <td className={`${cell} px-2 py-1.5 text-left tabular-nums`}>
              {qty(round3(lines.reduce((sum, l) => sum + Number(l.requestedQty), 0)))}
            </td>
            <td className={cell} />
            <td className={cell} />
            <td className={cell} />
          </tr>
        </tbody>
      ))}
    </table>
  );
}

/**
 * Summary under the item tables: each item once (Sr, Product Code, Item, UOM) with its Total
 * across all locations.
 */
function SummaryTable({ groups }: { groups: ItemGroup<PrintLine>[] }) {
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
        {groups.map((group, idx) => (
          <tr key={group.key}>
            <td className={`${cell} px-2 py-1 text-center`}>{idx + 1}</td>
            <td className={`${cell} px-2 py-1 font-medium`}>{group.lines[0].item.sku}</td>
            <td className={`${cell} px-2 py-1 font-medium`}>{group.lines[0].item.name}</td>
            <td className={`${cell} px-2 py-1 text-center uppercase`}>{group.unit}</td>
            <td className={`${cell} px-2 py-1 text-left font-bold tabular-nums`}>{qty(group.total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
