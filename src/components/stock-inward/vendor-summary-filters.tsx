"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  endOfMonth,
  endOfWeek,
  format,
  startOfMonth,
  startOfWeek,
  subMonths,
  subWeeks,
} from "date-fns";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ItemCombobox } from "@/components/shared/item-combobox";
import { checkRange, maxEndDate } from "@/lib/services/inward-vendor-summary-range";

type Supplier = { id: string; companyName: string };
type Item = { id: string; name: string; sku: string; itemCode: string };

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

/** Quick periods; weeks run Monday–Sunday. The dates can still be changed by hand afterwards. */
function presets(today = new Date()) {
  const week = { weekStartsOn: 1 as const };
  const lastWeek = subWeeks(today, 1);
  const lastMonth = subMonths(today, 1);
  return [
    { label: "This week", from: ymd(startOfWeek(today, week)), to: ymd(endOfWeek(today, week)) },
    { label: "Last week", from: ymd(startOfWeek(lastWeek, week)), to: ymd(endOfWeek(lastWeek, week)) },
    { label: "This month", from: ymd(startOfMonth(today)), to: ymd(endOfMonth(today)) },
    { label: "Last month", from: ymd(startOfMonth(lastMonth)), to: ymd(endOfMonth(lastMonth)) },
  ];
}

export function VendorSummaryFilters({
  suppliers,
  items,
  initial,
}: {
  suppliers: Supplier[];
  items: Item[];
  initial: { supplierId?: string; itemId?: string; from?: string; to?: string };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [supplierId, setSupplierId] = useState(initial.supplierId ?? "");
  const [itemId, setItemId] = useState(initial.itemId ?? "");
  const [from, setFrom] = useState(initial.from ?? presets()[2].from);
  const [to, setTo] = useState(initial.to ?? presets()[2].to);
  const [error, setError] = useState<string | null>(null);

  function run(next = { supplierId, itemId, from, to }) {
    if (!next.supplierId) return setError("Pick a vendor.");
    const range = checkRange(next.from, next.to);
    if (!range.ok) return setError(range.error);
    setError(null);
    const params = new URLSearchParams({ supplierId: next.supplierId, from: next.from, to: next.to });
    if (next.itemId) params.set("itemId", next.itemId);
    startTransition(() => router.push(`?${params.toString()}`));
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Vendor *</label>
          <Select value={supplierId} onValueChange={(v) => v && setSupplierId(v)}>
            <SelectTrigger className="w-60">
              <SelectValue placeholder="Select vendor" />
            </SelectTrigger>
            <SelectContent>
              {suppliers.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.companyName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Item</label>
          <div className="flex items-center gap-1">
            <ItemCombobox
              items={items}
              value={itemId || undefined}
              onChange={setItemId}
              placeholder="All items"
              className="w-60"
            />
            {itemId && (
              <Button type="button" variant="ghost" size="icon" onClick={() => setItemId("")} aria-label="Show all items">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="vs-from" className="text-xs text-muted-foreground">
            From *
          </label>
          <Input id="vs-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </div>
        <div className="space-y-1">
          <label htmlFor="vs-to" className="text-xs text-muted-foreground">
            To *
          </label>
          <Input
            id="vs-to"
            type="date"
            value={to}
            min={from || undefined}
            max={from ? maxEndDate(from) : undefined}
            onChange={(e) => setTo(e.target.value)}
            className="w-40"
          />
        </div>

        <Button type="submit" disabled={pending}>
          {pending ? "Loading..." : "Show Report"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Quick pick:</span>
        {presets().map((p) => (
          <Button
            key={p.label}
            type="button"
            variant={from === p.from && to === p.to ? "secondary" : "outline"}
            size="sm"
            onClick={() => {
              setFrom(p.from);
              setTo(p.to);
              if (supplierId) run({ supplierId, itemId, from: p.from, to: p.to });
            }}
          >
            {p.label}
          </Button>
        ))}
        <span className="text-xs text-muted-foreground">Any dates work, up to one month at a time.</span>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
