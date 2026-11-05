"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CheckboxMultiSelect } from "@/components/shared/checkbox-multi-select";
import { presets } from "@/components/stock-inward/vendor-summary-filters";
import { checkRange, maxEndDate } from "@/lib/services/inward-vendor-summary-range";

type AddressOption = { value: string; label: string };

/**
 * Outward Summary filters: any From/To dates (up to one month) and billing-address checkboxes.
 * All ticked = no address filter in the URL, so addresses added later are included too.
 */
export function OutwardSummaryFilters({
  addresses,
  initial,
}: {
  addresses: AddressOption[];
  /** `billing` empty = every address. */
  initial: { from?: string; to?: string; billing: string[] };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [from, setFrom] = useState(initial.from ?? presets()[2].from);
  const [to, setTo] = useState(initial.to ?? presets()[2].to);
  const [billingPick, setBillingPick] = useState({ all: initial.billing.length === 0, selected: initial.billing });
  const [error, setError] = useState<string | null>(null);

  function run(next = { from, to }) {
    if (!billingPick.all && billingPick.selected.length === 0) {
      return setError("Tick at least one billing address, or tick Select all addresses.");
    }
    const range = checkRange(next.from, next.to);
    if (!range.ok) return setError(range.error);
    setError(null);
    const params = new URLSearchParams({ from: next.from, to: next.to });
    if (!billingPick.all) billingPick.selected.forEach((b) => params.append("billing", b));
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
          <label htmlFor="os-from" className="text-xs text-muted-foreground">
            From *
          </label>
          <Input id="os-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </div>
        <div className="space-y-1">
          <label htmlFor="os-to" className="text-xs text-muted-foreground">
            To *
          </label>
          <Input
            id="os-to"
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

      <div className="space-y-1">
        <span className="text-xs text-muted-foreground">Billing address</span>
        {addresses.length === 0 ? (
          <p className="text-sm text-muted-foreground">No issued outwards have a billing address yet.</p>
        ) : (
          <CheckboxMultiSelect
            options={addresses.map((a) => ({ value: a.value, label: a.label, search: a.value, title: a.value }))}
            all={billingPick.all}
            selected={billingPick.selected}
            onChange={setBillingPick}
            allLabel={{ checkbox: "Select all addresses", button: "All addresses" }}
            noun="addresses"
            placeholder="Choose addresses"
            searchPlaceholder="Search name or address..."
            emptyText="No addresses found."
          />
        )}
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
              run({ from: p.from, to: p.to });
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
