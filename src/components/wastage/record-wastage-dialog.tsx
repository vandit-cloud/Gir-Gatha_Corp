"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { format } from "date-fns";
import { WastageReason } from "@prisma/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { warehouseWastageSchema, WASTE_REASON_LABELS } from "@/lib/validators/wastage";
import {
  createWarehouseWastageAction,
  getDisposableInwardLinesAction,
  type DisposableInwardLine,
} from "@/lib/actions/wastage-actions";

type ItemOption = { id: string; name: string; unit: string; warehouseId: string | null };
type WarehouseOption = { id: string; name: string; code: string };
type VendorOption = { id: string; companyName: string };

const NONE = "__none__";

type FormInput = z.input<typeof warehouseWastageSchema>;
type FormOutput = z.output<typeof warehouseWastageSchema>;

export function RecordWastageDialog({
  trigger,
  itemOptions,
  warehouseOptions,
  vendorOptions,
}: {
  trigger: ReactNode;
  itemOptions: ItemOption[];
  warehouseOptions: WarehouseOption[];
  vendorOptions: VendorOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [inwardLines, setInwardLines] = useState<DisposableInwardLine[] | null>(null);

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(warehouseWastageSchema),
    defaultValues: {
      itemId: "",
      warehouseId: "",
      inwardItemId: "",
      supplierId: null,
      quantity: 0,
      disposalMethod: "",
      date: format(new Date(), "yyyy-MM-dd"),
      remarks: "",
    },
  });

  const itemId = watch("itemId");
  const warehouseId = watch("warehouseId");
  const inwardItemId = watch("inwardItemId");
  const quantity = Number(watch("quantity")) || 0;
  const selectedItem = itemOptions.find((i) => i.id === itemId);

  // The received inward entries this item can be disposed of from; the newest is preselected.
  useEffect(() => {
    setValue("inwardItemId", "");
    if (!itemId || !warehouseId) {
      setInwardLines(null);
      return;
    }
    setInwardLines(null);
    let cancelled = false;
    getDisposableInwardLinesAction(itemId, warehouseId).then((result) => {
      if (cancelled || !result.ok) return;
      setInwardLines(result.data);
      if (result.data[0]) handleInwardChange(result.data[0].inwardItemId, result.data);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, warehouseId]);

  const selectedLine = inwardLines?.find((l) => l.inwardItemId === inwardItemId);
  const available = selectedLine?.quantity ?? 0;
  const unit = selectedItem?.unit ?? "";
  const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });

  // The disposal is charged to the inward's supplier unless the user picks another vendor.
  function handleInwardChange(value: string, lines = inwardLines ?? []) {
    setValue("inwardItemId", value, { shouldValidate: !!value });
    const line = lines.find((l) => l.inwardItemId === value);
    if (line?.supplierId) setValue("supplierId", line.supplierId);
  }

  function handleItemChange(value: string) {
    setValue("itemId", value);
    const item = itemOptions.find((i) => i.id === value);
    if (item?.warehouseId) setValue("warehouseId", item.warehouseId);
  }

  async function onSubmit(values: FormOutput) {
    setServerError(null);
    const result = await createWarehouseWastageAction(values);
    if (result.ok) {
      toast.success("Warehouse disposal recorded.");
      setOpen(false);
      reset();
      router.refresh();
    } else {
      setServerError(result.error);
      toast.error(result.error);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setServerError(null);
          reset();
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record Disposal</DialogTitle>
          <DialogDescription>
            Record wastage/dumping of stock already in the warehouse. The quantity is taken out of the chosen
            inward entry (added to its wastage) and deducted from the item&apos;s stock straight away.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {serverError && (
            <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
              {serverError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wastage-item">Item</Label>
              <Controller
                control={control}
                name="itemId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={handleItemChange}>
                    <SelectTrigger id="wastage-item" className="w-full">
                      <SelectValue placeholder="Select item" />
                    </SelectTrigger>
                    <SelectContent>
                      {itemOptions.map((i) => (
                        <SelectItem key={i.id} value={i.id}>
                          {i.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.itemId && <p className="text-sm text-destructive">{errors.itemId.message}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wastage-warehouse">Warehouse</Label>
              <Controller
                control={control}
                name="warehouseId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="wastage-warehouse" className="w-full">
                      <SelectValue placeholder="Select warehouse" />
                    </SelectTrigger>
                    <SelectContent>
                      {warehouseOptions.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name} ({w.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.warehouseId && <p className="text-sm text-destructive">{errors.warehouseId.message}</p>}
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="wastage-vendor">Vendor (optional)</Label>
              <Controller
                control={control}
                name="supplierId"
                render={({ field }) => (
                  <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                    <SelectTrigger id="wastage-vendor" className="w-full">
                      <SelectValue placeholder="Select vendor" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>None</SelectItem>
                      {vendorOptions.map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          {v.companyName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="wastage-inward">Inward Entry</Label>
              <Controller
                control={control}
                name="inwardItemId"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    onValueChange={(v) => v && handleInwardChange(v)}
                    disabled={!inwardLines || inwardLines.length === 0}
                  >
                    <SelectTrigger id="wastage-inward" className="w-full">
                      <SelectValue placeholder="Select inward entry" />
                    </SelectTrigger>
                    <SelectContent>
                      {(inwardLines ?? []).map((l) => (
                        <SelectItem key={l.inwardItemId} value={l.inwardItemId}>
                          {l.inwardNumber} · {format(new Date(l.date), "dd MMM yyyy")}
                          {l.supplierName ? ` · ${l.supplierName}` : ""} · {fmt(l.quantity)} {unit} left
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.inwardItemId && <p className="text-sm text-destructive">{errors.inwardItemId.message}</p>}
              <p className="text-xs text-muted-foreground">
                {!itemId || !warehouseId
                  ? "Select item and warehouse to see their received inward entries."
                  : !inwardLines
                    ? "Loading inward entries..."
                    : inwardLines.length === 0
                      ? "No received inward entry of this item in this warehouse has stock left."
                      : selectedLine
                        ? `Available on ${selectedLine.inwardNumber}: ${fmt(available)} ${unit}` +
                          (selectedLine.wastageQty > 0 ? ` (already wasted ${fmt(selectedLine.wastageQty)})` : "")
                        : ""}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="quantity">Quantity{selectedItem ? ` (${selectedItem.unit})` : ""}</Label>
              <Input id="quantity" type="number" step="0.001" min="0" {...register("quantity")} />
              {errors.quantity && <p className="text-sm text-destructive">{errors.quantity.message}</p>}
              {selectedLine && quantity > 0 && (
                <p className={`text-xs ${quantity > available ? "text-destructive" : "text-muted-foreground"}`}>
                  {quantity > available
                    ? `Only ${fmt(available)} ${unit} left on ${selectedLine.inwardNumber}.`
                    : `${selectedLine.inwardNumber} after disposal: ${fmt(available - quantity)} ${unit} (now ${fmt(available)})`}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="wastage-reason">Reason</Label>
              <Controller
                control={control}
                name="reason"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="wastage-reason" className="w-full">
                      <SelectValue placeholder="Select reason" />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.values(WastageReason).map((reason) => (
                        <SelectItem key={reason} value={reason}>
                          {WASTE_REASON_LABELS[reason] ?? reason}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.reason && <p className="text-sm text-destructive">{errors.reason.message}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="date">Date</Label>
              <Input id="date" type="date" {...register("date")} />
              {errors.date && <p className="text-sm text-destructive">{errors.date.message}</p>}
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="disposalMethod">Disposal method (optional)</Label>
              <Input id="disposalMethod" placeholder="e.g. Municipal waste collection, composting" {...register("disposalMethod")} />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="remarks">Remarks</Label>
              <Textarea id="remarks" rows={2} {...register("remarks")} />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Saving..." : "Record Disposal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
