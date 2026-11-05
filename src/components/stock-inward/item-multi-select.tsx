"use client";

import { CheckboxMultiSelect } from "@/components/shared/checkbox-multi-select";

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
  return (
    <CheckboxMultiSelect
      options={items.map((i) => ({ value: i.id, label: i.name, hint: `(${i.sku})`, search: `${i.sku} ${i.itemCode}` }))}
      all={allItems}
      selected={selected}
      onChange={(next) => onChange({ allItems: next.all, selected: next.selected })}
      allLabel={{ checkbox: "Select all items", button: "All items" }}
      noun="items"
      placeholder="Choose items"
      searchPlaceholder="Search by name, SKU or code..."
      emptyText="No items found."
    />
  );
}
