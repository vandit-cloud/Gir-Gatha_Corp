"use client";

import { useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

type Item = { id: string; name: string; sku: string; itemCode: string };

/**
 * Item checklist for the Vendor Summary. "Select all items" covers every item (including ones
 * added later); unticking it lets the user tick any mix of items in the searchable list.
 */
export function ItemMultiSelect({
  items,
  allItems,
  selected,
  onChange,
}: {
  items: Item[];
  allItems: boolean;
  selected: string[];
  onChange: (next: { allItems: boolean; selected: string[] }) => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = new Set(selected);
  const names = items.filter((i) => chosen.has(i.id)).map((i) => i.name);
  const label = allItems
    ? "All items"
    : names.length === 0
      ? "Choose items"
      : names.length <= 2
        ? names.join(", ")
        : `${names.length} items selected`;

  function toggle(id: string) {
    // Unticking one item while "all" is on keeps every other item ticked.
    const base = allItems ? items.map((i) => i.id) : selected;
    const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
    onChange({ allItems: next.length === items.length, selected: next.length === items.length ? [] : next });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <Checkbox
          checked={allItems}
          onCheckedChange={(checked) => onChange({ allItems: checked === true, selected: [] })}
        />
        Select all items
      </label>

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex h-8 w-60 items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30",
              !allItems && names.length === 0 && "text-muted-foreground",
            )}
          >
            <span className="line-clamp-1 text-left">{label}</span>
            <ChevronDownIcon className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search by name, SKU or code..." />
            <CommandList>
              <CommandEmpty>No items found.</CommandEmpty>
              {items.map((i) => {
                const checked = allItems || chosen.has(i.id);
                return (
                  <CommandItem
                    key={i.id}
                    // cmdk filters on this string, so include every searchable field
                    value={`${i.name} ${i.sku} ${i.itemCode} ${i.id}`}
                    onSelect={() => toggle(i.id)}
                    className="gap-2"
                  >
                    <Checkbox checked={checked} tabIndex={-1} className="pointer-events-none" />
                    {i.name} <span className="text-muted-foreground">({i.sku})</span>
                  </CommandItem>
                );
              })}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
