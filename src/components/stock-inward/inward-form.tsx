"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useFieldArray, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { Field, FieldLabel, FieldError, FieldDescription } from "@/components/ui/field";
import { ItemCombobox } from "@/components/shared/item-combobox";
import { Checkbox } from "@/components/ui/checkbox";
import { goodQtyChanges } from "@/lib/services/inward-stock-sync";
import {
  createInwardSchema,
  type CreateInwardInput,
} from "@/lib/validators/stock-inward";
import { createInwardAction, updateInwardAction } from "@/lib/actions/stock-inward-actions";

type WarehouseOption = { id: string; name: string };
type SupplierOption = { id: string; companyName: string };
type ItemOption = {
  id: string;
  sku: string;
  itemCode: string;
  name: string;
  unit: string;
  purchasePrice: number | null;
  taxPercent: number | null;
};
type VehicleOption = { id: string; vehicleNumber: string };
type DriverOption = { id: string; fullName: string };
type PoOption = {
  id: string;
  poNumber: string;
  supplierId: string;
  /** Draft / pending POs are listed so the user can see them, but only approved ones can be received. */
  status: string;
  items: {
    poItemId: string;
    itemId: string;
    remainingQty: number;
    rate: number;
    taxPercent: number | null;
  }[];
};

/** An earlier inward this one can be the next delivery of (see FollowUpPicker). */
export type FollowUpOption = {
  id: string;
  inwardNumber: string;
  /** "dd MMM yyyy" */
  date: string;
  status: string;
  supplierId: string | null;
  supplierName: string | null;
  purchaseOrderId: string | null;
  poNumber: string | null;
  warehouseId: string;
  /** The number the new delivery will get, e.g. INW-2026-000045/B. */
  nextNumber: string;
};

const NONE = "__none__";
const RECEIVABLE_PO_STATUSES = ["APPROVED", "PARTIALLY_RECEIVED"];
const PO_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft – approve to receive",
  PENDING_APPROVAL: "Pending approval",
  RECEIVED: "Fully received",
};

type InwardFormInput = z.input<typeof createInwardSchema>;

function emptyLine() {
  return {
    itemId: "",
    poItemId: null as string | null,
    quantity: 0,
    wastageQty: 0,
    unit: "",
    batchNumber: "",
    serialNumber: "",
    expiryDate: null as string | null,
    rate: null as number | null,
    taxPercent: null as number | null,
  };
}

export function InwardForm({
  warehouses,
  suppliers,
  items,
  vehicles,
  drivers,
  purchaseOrders,
  mode = "create",
  inwardId,
  defaultValues,
  received = false,
  followUpOptions = [],
}: {
  warehouses: WarehouseOption[];
  suppliers: SupplierOption[];
  items: ItemOption[];
  vehicles: VehicleOption[];
  drivers: DriverOption[];
  purchaseOrders: PoOption[];
  mode?: "create" | "edit";
  inwardId?: string;
  defaultValues?: CreateInwardInput;
  /** Editing a received inward: its warehouse and item list are locked (stock already went in). */
  received?: boolean;
  /** Create mode: earlier inwards this one can be filed under as the next delivery (…/B). */
  followUpOptions?: FollowUpOption[];
}) {
  const router = useRouter();
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const supplierNames = useMemo(() => new Map(suppliers.map((s) => [s.id, s.companyName])), [suppliers]);

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<InwardFormInput, unknown, CreateInwardInput>({
    resolver: zodResolver(createInwardSchema),
    defaultValues: defaultValues ?? {
      date: format(new Date(), "yyyy-MM-dd"),
      parentInwardId: null,
      supplierId: null,
      purchaseOrderId: null,
      invoiceNumber: "",
      vehicleId: null,
      driverId: null,
      warehouseId: "",
      remarks: "",
      items: [emptyLine()],
    },
  });

  const { fields, append, remove } = useFieldArray({ control, name: "items" });

  const supplierId = watch("supplierId");
  const purchaseOrderId = watch("purchaseOrderId");
  const parentInwardId = watch("parentInwardId");
  const parentInward = followUpOptions.find((o) => o.id === parentInwardId);

  /** Filing this inward under an earlier one copies that delivery's supplier, PO and warehouse. */
  function handleParentChange(id: string | null) {
    setValue("parentInwardId", id);
    const parent = followUpOptions.find((o) => o.id === id);
    if (!parent) return;
    setValue("supplierId", parent.supplierId);
    setValue("purchaseOrderId", parent.purchaseOrderId);
    setValue("warehouseId", parent.warehouseId, { shouldValidate: true });
  }

  const eligiblePOs = useMemo(
    () => purchaseOrders.filter((po) => !supplierId || po.supplierId === supplierId),
    [purchaseOrders, supplierId],
  );
  const hasReceivablePO = eligiblePOs.some((po) => RECEIVABLE_PO_STATUSES.includes(po.status));

  /** The supplier's latest receivable PO (the list is sorted by PO number). */
  function latestReceivablePO(forSupplierId: string | null) {
    if (!forSupplierId) return undefined;
    return purchaseOrders.findLast(
      (po) => po.supplierId === forSupplierId && RECEIVABLE_PO_STATUSES.includes(po.status),
    );
  }

  /** The selected PO's line for an item, so a manually picked item is received against it. */
  function poLineFor(poId: string | null | undefined, itemId: string) {
    if (!poId || !itemId) return undefined;
    return purchaseOrders.find((p) => p.id === poId)?.items.find((line) => line.itemId === itemId);
  }

  // Set when the PO is filled in automatically on load, so the saved line items are kept.
  const keepLinesForPoRef = useRef<string | null>(null);

  // A form that opens with a supplier but no PO (e.g. editing a direct inward) shows that
  // supplier's PO straight away. Only the PO is linked; the saved lines are not replaced.
  useEffect(() => {
    if (purchaseOrderId) return;
    const po = latestReceivablePO(supplierId ?? null);
    if (!po) return;
    keepLinesForPoRef.current = po.id;
    setValue("purchaseOrderId", po.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Items and quantities are entered by the user, never copied from the PO. When the PO
  // changes, re-link the lines already entered to the new PO's lines (or unlink them).
  useEffect(() => {
    if (purchaseOrderId && keepLinesForPoRef.current === purchaseOrderId) {
      keepLinesForPoRef.current = null;
      return;
    }
    getValues("items").forEach((line, index) => {
      setValue(`items.${index}.poItemId`, poLineFor(purchaseOrderId, line.itemId)?.poItemId ?? null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchaseOrderId]);

  function handleItemChange(index: number, itemId: string) {
    setValue(`items.${index}.itemId`, itemId);
    const item = itemMap.get(itemId);
    const poLine = poLineFor(purchaseOrderId, itemId);
    setValue(`items.${index}.poItemId`, poLine?.poItemId ?? null);
    if (item) {
      setValue(`items.${index}.unit`, item.unit);
      // Only prefill master values the line schema will accept; an invalid (e.g. negative)
      // master price would otherwise block Save on a field the user never touched.
      const price = item.purchasePrice;
      const tax = item.taxPercent;
      setValue(`items.${index}.rate`, price != null && price >= 0 ? price : null);
      setValue(`items.${index}.taxPercent`, tax != null && tax >= 0 && tax <= 100 ? tax : null);
    }
    // An item on the PO is received at the PO's agreed rate.
    if (poLine) {
      setValue(`items.${index}.rate`, poLine.rate);
      setValue(`items.${index}.taxPercent`, poLine.taxPercent);
    }
  }

  const watchedItems = watch("items");

  // Wastage typed on a row is taken straight out of its Quantity (500 received, 100 wasted
  // -> 400), so Quantity is always what goes into stock. Track each row's last wastage so
  // editing it (100 -> 150) only deducts the difference.
  const lastWastageRef = useRef(new Map<string, number>());

  function handleWastageChange(index: number, rowId: string, initialWastage: number, value: string) {
    const previous = lastWastageRef.current.get(rowId) ?? initialWastage;
    const next = Math.max(Number(value) || 0, 0);
    lastWastageRef.current.set(rowId, next);
    const quantity = Number(getValues(`items.${index}.quantity`)) || 0;
    // Round to the 3 decimals quantities are stored with, so float drift never shows up.
    const adjusted = Math.round((quantity + previous - next) * 1000) / 1000;
    setValue(`items.${index}.quantity`, adjusted, { shouldValidate: true });
  }

  // Received inward: by default the warehouse follows what this edit changes (wastage 0 -> 110
  // takes 110 out). Unticking saves the vendor's side only.
  const [syncStock, setSyncStock] = useState(true);
  const [savedLines] = useState(() => defaultValues?.items ?? []);
  const stockChanges = received ? goodQtyChanges(savedLines, (watchedItems ?? []) as typeof savedLines) : [];
  const itemName = (itemId: string) => items.find((i) => i.id === itemId);
  const warehouseName = warehouses.find((w) => w.id === defaultValues?.warehouseId)?.name ?? "the warehouse";

  async function onSubmit(data: CreateInwardInput) {
    const result =
      mode === "edit" && inwardId
        ? await updateInwardAction(inwardId, data, { syncStock: received && syncStock })
        : await createInwardAction(data);
    if (result.ok) {
      toast.success(mode === "edit" ? "Inward updated." : "Inward saved as draft.");
      router.push(`/stock/inward/${result.data.id}`);
    } else {
      toast.error(result.error);
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit, () => toast.error("Please fix the highlighted fields before saving."))}
      className="space-y-6"
    >
      {mode === "create" && followUpOptions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Next Delivery Of (optional)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Select
              value={parentInwardId ?? NONE}
              onValueChange={(v) => {
                if (!v) return;
                handleParentChange(v === NONE ? null : v);
              }}
            >
              <SelectTrigger className="w-full sm:max-w-xl">
                <SelectValue placeholder="No — this is a new delivery" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No — this is a new delivery</SelectItem>
                {followUpOptions.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.inwardNumber} · {o.date}
                    {o.supplierName && ` · ${o.supplierName}`}
                    {o.poNumber && ` · ${o.poNumber}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>
              {parentInward ? (
                <>
                  This will be saved as <strong>{parentInward.nextNumber}</strong>, the next delivery against{" "}
                  {parentInward.inwardNumber}
                  {parentInward.poNumber && ` (${parentInward.poNumber})`}. It gets its own date, approval and receipt.
                </>
              ) : (
                "Pick the earlier inward if the same vendor delivered more items of that order later (e.g. banana on the 31st, leaves the next morning)."
              )}
            </FieldDescription>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Inward Details</CardTitle>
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
                <Select value={field.value} onValueChange={field.onChange} disabled={received}>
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
            <FieldLabel>Supplier</FieldLabel>
            <Controller
              control={control}
              name="supplierId"
              render={({ field }) => (
                <Select
                  value={field.value ?? NONE}
                  onValueChange={(v) => {
                    field.onChange(v === NONE ? null : v);
                    // Auto-select the supplier's latest receivable PO; line items stay as the user entered them.
                    setValue("purchaseOrderId", latestReceivablePO(v === NONE ? null : v)?.id ?? null);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select supplier" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None</SelectItem>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.companyName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>

          <Field>
            <FieldLabel>Purchase Order</FieldLabel>
            <Controller
              control={control}
              name="purchaseOrderId"
              render={({ field }) => (
                <Select
                  value={field.value ?? NONE}
                  onValueChange={(v) => {
                    // Radix emits "" when the option list changes under the current value
                    // (e.g. right after a supplier switch auto-selects a PO); ignore it.
                    if (!v) return;
                    field.onChange(v === NONE ? null : v);
                    // Picking a PO first fills in its supplier.
                    const po = purchaseOrders.find((p) => p.id === v);
                    if (po && po.supplierId !== supplierId) setValue("supplierId", po.supplierId);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="None (direct inward)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None (direct inward)</SelectItem>
                    {eligiblePOs.map((po) => {
                      const receivable = RECEIVABLE_PO_STATUSES.includes(po.status) || po.id === field.value;
                      return (
                        <SelectItem key={po.id} value={po.id} disabled={!receivable}>
                          {po.poNumber}
                          {!supplierId && ` · ${supplierNames.get(po.supplierId) ?? ""}`}
                          {!receivable && (
                            <span className="text-muted-foreground"> ({PO_STATUS_LABEL[po.status] ?? po.status})</span>
                          )}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              )}
            />
            {supplierId && !hasReceivablePO && (
              <FieldDescription>
                {eligiblePOs.length === 0
                  ? "No purchase orders for this supplier."
                  : "This supplier's POs need approval before they can be received."}
              </FieldDescription>
            )}
          </Field>

          <Field>
            <FieldLabel htmlFor="invoiceNumber">Invoice Number</FieldLabel>
            <Input id="invoiceNumber" {...register("invoiceNumber")} />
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

          <Field className="sm:col-span-2 lg:col-span-3">
            <FieldLabel htmlFor="remarks">Remarks</FieldLabel>
            <Textarea id="remarks" rows={2} {...register("remarks")} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Line Items</CardTitle>
          <Button type="button" variant="outline" size="sm" onClick={() => append(emptyLine())} disabled={received}>
            <Plus className="mr-2 h-4 w-4" /> Add Row
          </Button>
        </CardHeader>
        <CardContent>
          {received && (
            <p className="mb-3 text-sm text-muted-foreground">
              This inward is received. Changes here correct the vendor&apos;s delivery; the warehouse and items stay
              locked. Wastage or quantity changes can also update warehouse stock (below).
            </p>
          )}
          {errors.items?.message && (
            <p className="mb-2 text-sm text-destructive">{errors.items.message as string}</p>
          )}
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[220px]">Item *</TableHead>
                  <TableHead className="w-28">Quantity *</TableHead>
                  <TableHead className="w-24">Unit</TableHead>
                  <TableHead className="w-32">Batch #</TableHead>
                  <TableHead className="w-32">Serial #</TableHead>
                  <TableHead className="w-40">Expiry Date</TableHead>
                  <TableHead className="w-28">Wastage</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {fields.map((field, index) => {
                  const line = watchedItems?.[index];
                  const quantity = Number(line?.quantity ?? 0);
                  const wastageQty = Number(line?.wastageQty ?? 0);

                  return (
                    <TableRow key={field.id}>
                      <TableCell>
                        <ItemCombobox
                          items={items}
                          value={line?.itemId || undefined}
                          onChange={(v) => handleItemChange(index, v)}
                          disabled={received}
                        />
                        <FieldError errors={[errors.items?.[index]?.itemId]} />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="0.001"
                          min="0"
                          {...register(`items.${index}.quantity`)}
                        />
                        <FieldError errors={[errors.items?.[index]?.quantity]} />
                      </TableCell>
                      <TableCell>
                        <Input {...register(`items.${index}.unit`)} readOnly className="bg-muted" />
                      </TableCell>
                      <TableCell>
                        <Input {...register(`items.${index}.batchNumber`)} />
                      </TableCell>
                      <TableCell>
                        <Input {...register(`items.${index}.serialNumber`)} />
                      </TableCell>
                      <TableCell>
                        <Input type="date" {...register(`items.${index}.expiryDate`)} />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="0.001"
                          min="0"
                          {...register(`items.${index}.wastageQty`, {
                            onChange: (e) =>
                              handleWastageChange(index, field.id, Number(field.wastageQty ?? 0), e.target.value),
                          })}
                          aria-invalid={!!errors.items?.[index]?.wastageQty}
                        />
                        <FieldError errors={[errors.items?.[index]?.wastageQty]} />
                        {wastageQty > 0 && (
                          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                            Received: {(quantity + wastageQty).toLocaleString()}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={fields.length === 1 || received}
                          onClick={() => remove(index)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {stockChanges.length > 0 && (
            <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950/40">
              <label className="flex cursor-pointer items-start gap-2 font-medium">
                <Checkbox
                  className="mt-0.5"
                  checked={syncStock}
                  onCheckedChange={(checked) => setSyncStock(checked === true)}
                />
                Update warehouse stock in {warehouseName}
              </label>
              <ul className="mt-2 ml-6 space-y-0.5 tabular-nums">
                {stockChanges.map((c) => {
                  const item = itemName(c.itemId);
                  const amount = `${Math.abs(c.change).toLocaleString()} ${item?.unit ?? ""}`.trim();
                  return (
                    <li key={c.itemId} className={syncStock ? undefined : "text-muted-foreground line-through"}>
                      {item?.name ?? "Item"}: {c.change < 0 ? `remove ${amount}` : `add ${amount}`}
                      {c.change < 0 && c.wastageUp ? " (wastage)" : ""}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 ml-6 text-xs text-muted-foreground">
                {syncStock
                  ? "Saved changes will move warehouse stock by the amounts above. Untick if this stock has already gone out or was corrected with a Stock Adjustment."
                  : "Only the vendor's delivery will change; warehouse stock stays as it is."}
              </p>
            </div>
          )}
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
    </form>
  );
}
