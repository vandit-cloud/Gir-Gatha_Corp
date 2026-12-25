"use client";

import { useState } from "react";
import { ChevronDownIcon, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { normalizeLocation } from "@/lib/outward-locations";

export type LocationOption = { id: string; name: string };

/**
 * Picker for an outward line's location, or the challan's kitchen (`noun`): pick a saved name or
 * type a new one (it joins the saved list when the outward is saved). Super Admins get a × beside
 * each saved name.
 */
export function LocationCombobox({
  locations,
  value,
  onChange,
  onRemoveSaved,
  noun = "location",
  id,
  className,
}: {
  locations: LocationOption[];
  value: string | undefined;
  onChange: (location: string) => void;
  /** Given only to Super Admins: asks to remove a name from the saved list. */
  onRemoveSaved?: (location: LocationOption) => void;
  /** What is being picked, for the texts shown. */
  noun?: "location" | "kitchen";
  id?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const typed = normalizeLocation(search);
  const exactMatch = typed ? locations.some((l) => l.name.toLowerCase() === typed.toLowerCase()) : false;

  function pick(location: string) {
    onChange(location);
    setSearch("");
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          className={cn(
            "flex h-8 w-full items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50",
            !value && "text-muted-foreground",
            className,
          )}
        >
          <span className="line-clamp-1 text-left">{value || `No ${noun}`}</span>
          <ChevronDownIcon className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={`Search or type a new ${noun}...`} value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>{typed ? `No saved ${noun} matches.` : `No saved ${noun}s yet.`}</CommandEmpty>
            {typed && !exactMatch && (
              // forceMount on the group too: the search filter would otherwise hide the whole group.
              <CommandGroup forceMount>
                {/* Always shown while typing, so a new name can be used straight away. */}
                <CommandItem value={`__new__ ${typed}`} onSelect={() => pick(typed)} forceMount>
                  <Plus className="size-4" /> Use &ldquo;{typed}&rdquo;
                </CommandItem>
              </CommandGroup>
            )}
            {locations.length > 0 && (
              <CommandGroup heading={`Saved ${noun}s`}>
                {locations.map((l) => (
                  // The × sits beside the option, not inside it, so clicking it never picks the name.
                  <div key={l.id} className="flex items-center gap-1">
                    <CommandItem
                      value={`${l.name} ${l.id}`}
                      data-checked={l.name === value}
                      className="min-w-0 flex-1"
                      onSelect={() => pick(l.name)}
                    >
                      <span className="truncate">{l.name}</span>
                    </CommandItem>
                    {onRemoveSaved && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${l.name} from the saved list`}
                        title="Remove from saved list"
                        onClick={() => {
                          setOpen(false);
                          onRemoveSaved(l);
                        }}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </CommandGroup>
            )}
            {value && (
              <CommandGroup forceMount>
                <CommandItem value="__clear__" onSelect={() => pick("")} forceMount className="text-muted-foreground">
                  <X className="size-4" /> Clear {noun}
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
