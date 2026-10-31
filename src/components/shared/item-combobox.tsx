"use client";

import { useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

type ComboboxItem = { id: string; name: string; sku: string; itemCode?: string };

/** Item picker with a search box; matches on name, SKU and item code. */
export function ItemCombobox({
  items,
  value,
  onChange,
  placeholder = "Select item",
  className,
  disabled,
}: {
  items: ComboboxItem[];
  value: string | undefined;
  onChange: (itemId: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = value ? items.find((i) => i.id === value) : undefined;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "flex h-8 w-full items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50",
            !selected && "text-muted-foreground",
            className
          )}
        >
          <span className="line-clamp-1 text-left">
            {selected ? `${selected.name} (${selected.sku})` : placeholder}
          </span>
          <ChevronDownIcon className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search by name, SKU or code..." />
          <CommandList>
            <CommandEmpty>No items found.</CommandEmpty>
            {items.map((i) => (
              <CommandItem
                key={i.id}
                // cmdk filters on this string, so include every searchable field
                value={`${i.name} ${i.sku} ${i.itemCode ?? ""} ${i.id}`}
                data-checked={i.id === value}
                onSelect={() => {
                  onChange(i.id);
                  setOpen(false);
                }}
              >
                {i.name} ({i.sku})
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
