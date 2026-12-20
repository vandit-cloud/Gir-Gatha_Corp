"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useFieldArray, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import { toast } from "sonner";
import { BookmarkPlus, MapPin, Plus, Trash2, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Field, FieldLabel, FieldError } from "@/components/ui/field";
import { ItemCombobox } from "@/components/shared/item-combobox";
import { LocationCombobox, type LocationOption } from "@/components/stock-outward/location-combobox";
import { locationBlocks, normalizeLocation, orderLinesByLocation, type LocationBlock } from "@/lib/outward-locations";
import {
  createOutwardSchema,
  type CreateOutwardInput,
} from "@/lib/validators/stock-outward";
import {
  createOutwardAction,
  updateOutwardAction,
  saveDeliveryAddressAction,
  deleteSavedAddressAction,
  deleteSavedLocationAction,
} from "@/lib/actions/stock-outward-actions";

type WarehouseOption = { id: string; name: string };
type ItemOption = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  /** Stock on hand per warehouse id; availability is the selected warehouse's balance. */
  stockByWarehouse: Record<string, number>;
};
type VehicleOption = { id: string; vehicleNumber: string };
type DriverOption = { id: string; fullName: string };
type AddressOption = { id: string; address: string };
type AddressFieldName = "billingAddress" | "deliveryAddress";

const NONE = "__none__";

type OutwardFormInput = z.input<typeof createOutwardSchema>;

/** Units are stored upper-cased so "kg" and "KG" are one option. */
function normalizeUnit(unit: string) {
  return unit.trim().toUpperCase();
}

/** A new row belongs to a location block and carries that block's location. */
function emptyLine(location = "") {
  return {
    itemId: "",
    requestedQty: 0,
    // Filled from the item's own unit once an item is picked.
    unit: "",
    batchNumber: "",
    serialNumber: "",
    crates: undefined,
    location,
  };
}

export function OutwardForm({
  warehouses,
  items,
  vehicles,
  drivers,
  savedAddresses,
  savedLocations = [],
  canRemoveAddresses = false,
  mode = "create",
  outwardId,
  orderId,
  defaultValues,
}: {
  warehouses: WarehouseOption[];
  items: ItemOption[];
  vehicles: VehicleOption[];
  drivers: DriverOption[];
  savedAddresses: AddressOption[];
  savedLocations?: LocationOption[];
  /** Super Admins get a × beside each saved address and location to remove it from the list. */
  canRemoveAddresses?: boolean;
  mode?: "create" | "edit";
  outwardId?: string;
  /** The challan's Order ID: fixed in Settings for new outwards, the saved one when editing. Shown, not typed. */
  orderId: string;
  defaultValues?: CreateOutwardInput;
}) {
  const router = useRouter();
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  // Every unit used by the item master (KG, PCS, ...), upper-cased and de-duplicated.
  // Crates are counted in their own column, not as a unit.
  const unitOptions = useMemo(
    () => [...new Set(items.map((i) => normalizeUnit(i.unit)).filter(Boolean))],
    [items],
  );

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<OutwardFormInput, unknown, CreateOutwardInput>({
    resolver: zodResolver(createOutwardSchema),
    // Rows of one location sit together, so each location shows as one block.
    defaultValues: defaultValues ? { ...defaultValues, items: orderLinesByLocation(defaultValues.items) } : {
      date: format(new Date(), "yyyy-MM-dd"),
      department: "",
      project: "",
      warehouseId: "",
      vehicleId: null,
      driverId: null,
      destination: "",
      deliveryAddress: "",
      billingAddress: "",
      sealNumber: "",
      kitchen: "",
      crates: undefined,
      setTemp: "",
      displayTemp: "",
      departureTemp: "",
      showSummary: true,
      receiver: "",
      purpose: "",
      remarks: "",
      items: [emptyLine()],
    },
  });

  const { fields, append, insert, remove, replace } = useFieldArray({ control, name: "items" });
  const watchedItems = watch("items");
  const blocks = locationBlocks(watchedItems ?? []);
  const selectedWarehouseId = watch("warehouseId");
  const [billingAddress, deliveryAddress] = watch(["billingAddress", "deliveryAddress"]);
  const watchedAddresses: Record<AddressFieldName, string | undefined> = { billingAddress, deliveryAddress };
  const [addresses, setAddresses] = useState(savedAddresses);
  const [savingAddress, startSavingAddress] = useTransition();
  // Which address dropdown is open; controlled so the × can close it before the confirm box opens.
  const [openAddressSelect, setOpenAddressSelect] = useState<AddressFieldName | null>(null);
  const [addressToRemove, setAddressToRemove] = useState<AddressOption | null>(null);
  const [removingAddress, startRemovingAddress] = useTransition();
  const [locations, setLocations] = useState(savedLocations);
  const [locationToRemove, setLocationToRemove] = useState<LocationOption | null>(null);
  const [removingLocation, startRemovingLocation] = useTransition();

  function confirmRemoveLocation() {
    const target = locationToRemove;
    if (!target) return;
    startRemovingLocation(async () => {
      const result = await deleteSavedLocationAction(target.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      // Rows already using it keep their text; only the saved-list entry goes.
      setLocations((prev) => prev.filter((l) => l.id !== target.id));
      setLocationToRemove(null);
      toast.success("Location removed from the saved list.");
    });
  }

  /** "Add item" in a block: a new row at the end of that block, with its location. */
  function addItem(block: LocationBlock) {
    insert(block.end, emptyLine(block.location));
  }

  /** "Add location": a new block at the end, whose location is picked in its header row. */
  function addLocationBlock() {
    if (blocks.some((b) => !b.location)) {
      toast.error("Pick the location of the block that has none first.");
      return;
    }
    append(emptyLine(""));
  }

  /**
   * Picking a block's location sets it on every row of the block. If another block already has
   * that location, the rows join it, so a location is never split in two (just like the print).
   */
  function changeBlockLocation(block: LocationBlock, location: string) {
    const key = normalizeLocation(location)?.toLowerCase() ?? "";
    const joinsAnother = blocks.some(
      (b) => b.start !== block.start && (normalizeLocation(b.location)?.toLowerCase() ?? "") === key,
    );
    if (joinsAnother) {
      const rows = (getValues("items") ?? []).map((row, i) =>
        i >= block.start && i < block.end ? { ...row, location } : row,
      );
      replace(orderLinesByLocation(rows));
      toast.info(location ? `Items moved into the ${location} block.` : "Items moved into the block without a location.");
      return;
    }
    for (let i = block.start; i < block.end; i++) {
      setValue(`items.${i}.location`, location, { shouldDirty: true });
    }
  }

  function confirmRemoveAddress() {
    const target = addressToRemove;
    if (!target) return;
    startRemovingAddress(async () => {
      const result = await deleteSavedAddressAction(target.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      // The text already typed in the boxes stays; only the saved-list entry goes.
      setAddresses((prev) => prev.filter((a) => a.id !== target.id));
      setAddressToRemove(null);
      toast.success("Address removed from the saved list.");
    });
  }

  function saveAddress(field: AddressFieldName, address: string) {
    startSavingAddress(async () => {
      const result = await saveDeliveryAddressAction({ address });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const saved = result.data;
      setValue(field, saved.address);
      setAddresses((prev) =>
        prev.some((a) => a.id === saved.id)
          ? prev
          : [...prev, saved].sort((a, b) => a.address.localeCompare(b.address)),
      );
      toast.success("Address added to the saved list.");
    });
  }

  /** Saved-address dropdown that fills an editable textarea, with a button to add the typed text to the list. */
  function renderAddressField(field: AddressFieldName, label: string) {
    const value = watchedAddresses[field] ?? "";
    const isSaved = addresses.some((a) => a.address === value.trim());
    return (
      <Field>
        <FieldLabel htmlFor={field}>{label}</FieldLabel>
        <Select
          // Reset to the placeholder after each pick so the same address can be chosen again.
          value=""
          open={openAddressSelect === field}
          onOpenChange={(open) => setOpenAddressSelect(open ? field : null)}
          onValueChange={(id) => {
            const picked = addresses.find((a) => a.id === id);
            if (picked) setValue(field, picked.address, { shouldDirty: true });
          }}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder={addresses.length ? "Pick a saved address…" : "No saved addresses yet"} />
          </SelectTrigger>
          <SelectContent>
            {addresses.map((a) => (
              // The × sits beside the option, not inside it, so clicking it never picks the address.
              <div key={a.id} className="flex items-center gap-1">
                <SelectItem value={a.id} className="min-w-0 flex-1">
                  <span className="truncate">{a.address.replace(/\s*\n\s*/g, ", ")}</span>
                </SelectItem>
                {canRemoveAddresses && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                    aria-label="Remove this saved address"
                    title="Remove from saved list"
                    onClick={() => {
                      setOpenAddressSelect(null);
                      setAddressToRemove(a);
                    }}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
          </SelectContent>
        </Select>
        <Textarea
          id={field}
          rows={4}
          placeholder="Name on the first line, then the address (and GSTIN)"
          {...register(field)}
        />
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={savingAddress || !value.trim() || isSaved}
            onClick={() => saveAddress(field, value)}
          >
            <BookmarkPlus className="mr-2 h-4 w-4" />
            {isSaved ? "Saved in list" : savingAddress ? "Saving..." : "Save to address list"}
          </Button>
        </div>
      </Field>
    );
  }

  function handleItemChange(index: number, itemId: string) {
    setValue(`items.${index}.itemId`, itemId);
    const item = itemMap.get(itemId);
    if (item) setValue(`items.${index}.unit`, normalizeUnit(item.unit));
  }

  /**
   * Keeps the challan's Crates field equal to the sum of the line crates. Only called when a
   * line's crates change (or a row with crates is removed), so a hand-typed total on a slip
   * without per-line crates is left alone.
   */
  function syncChallanCrates() {
    const lineCrates = (getValues("items") ?? [])
      .map((line) => line.crates)
      .filter((v) => v !== "" && v != null)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    setValue("crates", lineCrates.length ? lineCrates.reduce((sum, n) => sum + n, 0) : "", {
      shouldDirty: true,
      shouldValidate: true,
    });
  }

  function removeLine(index: number) {
    const hadCrates = getValues(`items.${index}.crates`);
    remove(index);
    if (hadCrates !== "" && hadCrates != null) syncChallanCrates();
  }

  async function onSubmit(data: CreateOutwardInput) {
    const result =
      mode === "edit" && outwardId
        ? await updateOutwardAction(outwardId, data)
        : await createOutwardAction(data);
    if (result.ok) {
      toast.success(mode === "edit" ? "Outward request updated." : "Outward request saved as draft.");
      router.push(`/stock/outward/${result.data.id}`);
    } else {
      toast.error(result.error);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Outward Details</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field>
            <FieldLabel htmlFor="date">Date *</FieldLabel>
            <Input id="date" type="date" {...register("date")} />
            <FieldError errors={[errors.date]} />
          </Field>

          <Field>
            <FieldLabel>Warehouse *</FieldLabel>
            <Controller
              control={control}
              name="warehouseId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select warehouse" />
                  </SelectTrigger>
                  <SelectContent>
                    {warehouses.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <FieldError errors={[errors.warehouseId]} />
          </Field>

          <Field>
            <FieldLabel htmlFor="department">Department</FieldLabel>
            <Input id="department" {...register("department")} />
          </Field>

          <Field>
            <FieldLabel htmlFor="project">Project</FieldLabel>
            <Input id="project" {...register("project")} />
          </Field>

          <Field>
            <FieldLabel>Vehicle</FieldLabel>
            <Controller
              control={control}
              name="vehicleId"
              render={({ field }) => (
                <Select
                  value={field.value ?? NONE}
                  onValueChange={(v) => field.onChange(v === NONE ? null : v)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None</SelectItem>
                    {vehicles.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.vehicleNumber}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>

          <Field>
            <FieldLabel>Driver</FieldLabel>
            <Controller
              control={control}
              name="driverId"
              render={({ field }) => (
                <Select
                  value={field.value ?? NONE}
                  onValueChange={(v) => field.onChange(v === NONE ? null : v)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None</SelectItem>
                    {drivers.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="destination">Destination</FieldLabel>
            <Input id="destination" {...register("destination")} />
          </Field>

          <Field>
            <FieldLabel htmlFor="receiver">Receiver</FieldLabel>
            <Input id="receiver" {...register("receiver")} />
          </Field>

          <Field>
            <FieldLabel htmlFor="purpose">Purpose</FieldLabel>
            <Input id="purpose" {...register("purpose")} />
          </Field>

          <Field className="sm:col-span-2 lg:col-span-3">
            <FieldLabel htmlFor="remarks">Remarks</FieldLabel>
            <Textarea id="remarks" rows={2} {...register("remarks")} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Delivery Challan Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {renderAddressField("billingAddress", "Billing Address")}
            {renderAddressField("deliveryAddress", "Delivery Address")}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field>
              <FieldLabel htmlFor="orderId">Order ID</FieldLabel>
              {/* Fixed customer order number (set in Settings), so it is never mistyped. */}
              <Input id="orderId" value={orderId} readOnly tabIndex={-1} className="bg-muted text-muted-foreground" />
            </Field>
            <Field>
              <FieldLabel htmlFor="sealNumber">Seal No</FieldLabel>
              <Input id="sealNumber" {...register("sealNumber")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="kitchen">Kitchen</FieldLabel>
              <Input id="kitchen" {...register("kitchen")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="crates">Crates</FieldLabel>
              <Input
                id="crates"
                type="number"
                min="0"
                step="1"
                placeholder="Total from line items"
                {...register("crates")}
              />
              <FieldError errors={[errors.crates]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="setTemp">Set Temp</FieldLabel>
              <Input id="setTemp" placeholder="e.g. 8°C" {...register("setTemp")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="displayTemp">Display Temp</FieldLabel>
              <Input id="displayTemp" placeholder="Leave blank to hand-write" {...register("displayTemp")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="departureTemp">Departure Temp</FieldLabel>
              <Input id="departureTemp" placeholder="Leave blank to hand-write" {...register("departureTemp")} />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Line Items</CardTitle>
          <p className="text-sm text-muted-foreground">
            Pick each location once, then add its items under it. Use &quot;Add location&quot; for the next location.
          </p>
        </CardHeader>
        <CardContent>
          {errors.items?.message && (
            <p className="mb-2 text-sm text-destructive">{errors.items.message as string}</p>
          )}
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[220px]">Item *</TableHead>
                  <TableHead className="w-32">Available Qty</TableHead>
                  <TableHead className="w-28">Requested Qty *</TableHead>
                  <TableHead className="w-32">Unit</TableHead>
                  <TableHead className="w-32">Batch #</TableHead>
                  <TableHead className="w-32">Serial #</TableHead>
                  <TableHead className="w-24">Crates</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {blocks.map((block) => (
                  <Fragment key={fields[block.start]?.id ?? block.start}>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableCell colSpan={8}>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="flex items-center gap-1 text-sm font-medium">
                            <MapPin className="h-4 w-4 text-muted-foreground" /> Location
                          </span>
                          <LocationCombobox
                            className="w-64 bg-background"
                            locations={locations}
                            value={block.location || undefined}
                            onChange={(v) => changeBlockLocation(block, v)}
                            onRemoveSaved={canRemoveAddresses ? setLocationToRemove : undefined}
                          />
                          <span className="text-xs text-muted-foreground">
                            {block.end - block.start} {block.end - block.start === 1 ? "item" : "items"}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="bg-background"
                            onClick={() => addItem(block)}
                          >
                            <Plus className="mr-2 h-4 w-4" /> Add item
                          </Button>
                        </div>
                        <FieldError errors={[errors.items?.[block.start]?.location]} />
                      </TableCell>
                    </TableRow>
                    {fields.slice(block.start, block.end).map((field, offset) => {
                      const index = block.start + offset;
                      const line = watchedItems?.[index];
                      const selectedItem = line?.itemId ? itemMap.get(line.itemId) : undefined;
                      const requestedQty = Number(line?.requestedQty ?? 0);
                      const available = selectedItem ? (selectedItem.stockByWarehouse[selectedWarehouseId] ?? 0) : 0;
                      const exceeds = selectedItem != null && requestedQty > available;

                      return (
                        <TableRow key={field.id}>
                          <TableCell>
                            <ItemCombobox
                              items={items}
                              value={line?.itemId || undefined}
                              onChange={(v) => handleItemChange(index, v)}
                            />
                            <FieldError errors={[errors.items?.[index]?.itemId]} />
                          </TableCell>
                          <TableCell className="tabular-nums text-muted-foreground">
                            {selectedItem && selectedWarehouseId ? `${available.toLocaleString()} ${selectedItem.unit}` : "—"}
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              step="0.001"
                              min="0"
                              className={exceeds ? "border-destructive" : undefined}
                              {...register(`items.${index}.requestedQty`)}
                            />
                            {exceeds && (
                              <p className="mt-1 text-xs text-destructive">Exceeds available stock</p>
                            )}
                          </TableCell>
                          <TableCell>
                            <Controller
                              control={control}
                              name={`items.${index}.unit`}
                              render={({ field }) => (
                                <Select value={field.value} onValueChange={field.onChange}>
                                  <SelectTrigger className="w-full">
                                    <SelectValue placeholder="Unit" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {/* Keep a saved unit selectable even if no item uses it any more. */}
                                    {[...new Set([...unitOptions, field.value].filter(Boolean))].map((u) => (
                                      <SelectItem key={u} value={u}>
                                        {u}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              )}
                            />
                          </TableCell>
                          <TableCell>
                            <Input {...register(`items.${index}.batchNumber`)} />
                          </TableCell>
                          <TableCell>
                            <Input {...register(`items.${index}.serialNumber`)} />
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min="0"
                              step="1"
                              {...register(`items.${index}.crates`, { onChange: syncChallanCrates })}
                            />
                            <FieldError errors={[errors.items?.[index]?.crates]} />
                          </TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              disabled={fields.length === 1}
                              onClick={() => removeLine(index)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <Controller
              control={control}
              name="showSummary"
              render={({ field }) => (
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox
                    className="mt-0.5"
                    checked={field.value !== false}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                  />
                  <span>
                    Show Summary on the challan
                    <span className="block text-xs text-muted-foreground">
                      Each item once with its total across locations. Prints only when there are 2 or more locations.
                    </span>
                  </span>
                </label>
              )}
            />
            <Button type="button" variant="outline" size="sm" onClick={addLocationBlock}>
              <MapPin className="mr-2 h-4 w-4" /> Add location
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving..." : mode === "edit" ? "Save Changes" : "Save as Draft"}
        </Button>
      </div>

      <AlertDialog
        open={addressToRemove !== null}
        onOpenChange={(open) => {
          if (!open && !removingAddress) setAddressToRemove(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this saved address?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p className="whitespace-pre-line rounded-md border bg-muted/50 p-2 text-foreground">
                  {addressToRemove?.address}
                </p>
                <p>
                  It disappears from both the Billing and Delivery address lists. Outwards that already use it
                  keep it unchanged.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removingAddress}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmRemoveAddress();
              }}
              disabled={removingAddress}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {removingAddress ? "Removing..." : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={locationToRemove !== null}
        onOpenChange={(open) => {
          if (!open && !removingLocation) setLocationToRemove(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this saved location?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p className="rounded-md border bg-muted/50 p-2 text-foreground">{locationToRemove?.name}</p>
                <p>It disappears from the location list. Outwards that already use it keep it unchanged.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removingLocation}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmRemoveLocation();
              }}
              disabled={removingLocation}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {removingLocation ? "Removing..." : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
