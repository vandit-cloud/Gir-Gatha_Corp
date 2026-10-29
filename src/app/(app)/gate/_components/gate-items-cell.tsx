import Link from "next/link";
import type { GateStockDoc } from "@/lib/services/gate";

const qty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

/**
 * Items carried on a gate visit, grouped by the stock document they were recorded on:
 * "<doc #> · <warehouse>" then one line per item with its quantity, crates and current stock.
 */
export function GateItemsCell({ docs, label }: { docs: GateStockDoc[]; label?: string }) {
  if (docs.length === 0) return <span className="text-muted-foreground">—</span>;

  return (
    <div className="min-w-64 space-y-2 text-xs">
      {label && <p className="font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>}
      {docs.map((doc) => (
        <div key={doc.id} className="space-y-0.5">
          <p className="text-muted-foreground">
            <Link href={doc.href} className="font-medium text-foreground hover:underline">
              {doc.number}
            </Link>
            {" · "}
            {doc.warehouse}
          </p>
          <ul className="space-y-0.5">
            {doc.lines.map((line) => (
              <li key={line.id}>
                <span className="font-mono text-muted-foreground">{line.itemCode}</span> {line.itemName} —{" "}
                <span className="font-semibold tabular-nums">
                  {qty(line.quantity)} {line.unit}
                </span>
                {line.crates != null && <span className="tabular-nums"> · {line.crates} crates</span>}
                <span className="text-muted-foreground tabular-nums">
                  {" "}
                  (stock {qty(line.currentStock)} {line.unit})
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
