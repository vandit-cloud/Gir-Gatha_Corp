"use client";

import { useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

export type MultiSelectOption = {
  value: string;
  label: string;
  /** Muted text after the label, e.g. "(SKU-1)". */
  hint?: string;
  /** Extra text the search box matches on (codes, full address...). */
  search?: string;
  /** Tooltip on the option, e.g. the full address. */
  title?: string;
};

/**
 * "Select all" checkbox plus a searchable dropdown checklist. "All" covers every option,
 * including ones added later; unticking it lets the user tick any mix in the list.
 */
export function CheckboxMultiSelect({
  options,
  all,
  selected,
  onChange,
  allLabel,
  noun,
  placeholder,
  searchPlaceholder = "Search...",
  emptyText = "Nothing found.",
}: {
  options: MultiSelectOption[];
  all: boolean;
  selected: string[];
  onChange: (next: { all: boolean; selected: string[] }) => void;
  /** Checkbox text and button text when all are chosen, e.g. "Select all items" / "All items". */
  allLabel: { checkbox: string; button: string };
  /** Plural noun for "3 items selected". */
  noun: string;
  placeholder: string;
  searchPlaceholder?: string;
  emptyText?: string;
}) {
  const [open, setOpen] = useState(false);
  const chosen = new Set(selected);
  const names = options.filter((o) => chosen.has(o.value)).map((o) => o.label);
  const label = all
    ? allLabel.button
    : names.length === 0
      ? placeholder
      : names.length <= 2
        ? names.join(", ")
        : `${names.length} ${noun} selected`;

  function toggle(value: string) {
    // Unticking one option while "all" is on keeps every other option ticked.
    const base = all ? options.map((o) => o.value) : selected;
    const next = base.includes(value) ? base.filter((x) => x !== value) : [...base, value];
    const everything = next.length === options.length;
    onChange({ all: everything, selected: everything ? [] : next });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <Checkbox checked={all} onCheckedChange={(checked) => onChange({ all: checked === true, selected: [] })} />
        {allLabel.checkbox}
      </label>

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex h-8 w-60 items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30",
              !all && names.length === 0 && "text-muted-foreground",
            )}
          >
            <span className="line-clamp-1 text-left">{label}</span>
            <ChevronDownIcon className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <Command>
            <CommandInput placeholder={searchPlaceholder} />
            <CommandList>
              <CommandEmpty>{emptyText}</CommandEmpty>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  // cmdk filters on this string, so include every searchable field
                  value={`${o.label} ${o.search ?? ""} ${o.value}`}
                  onSelect={() => toggle(o.value)}
                  title={o.title}
                  className="gap-2"
                >
                  <Checkbox checked={all || chosen.has(o.value)} tabIndex={-1} className="pointer-events-none" />
                  {o.label}
                  {o.hint && <span className="text-muted-foreground">{o.hint}</span>}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
