import { z } from "zod";
import { hasMaxDecimals } from "@/lib/validators/common";

export const inwardItemInputSchema = z.object({
  itemId: z.string().min(1, "Item is required"),
  poItemId: z.string().optional().nullable(),
  // May be 0 only when the whole delivery was wasted (see the refine below).
  quantity: z.coerce.number().nonnegative("Quantity cannot be negative"),
  // Wasted on arrival, already taken out of `quantity` (the form deducts it as it is
  // typed), so delivered = quantity + wastageQty. Recorded for reference only.
  wastageQty: z.coerce
    .number()
    .min(0, "Wastage cannot be negative")
    .refine((value) => hasMaxDecimals(value, 3), "Wastage can have at most 3 decimal places")
    .default(0),
  unit: z.string().min(1, "Unit is required"),
  batchNumber: z.string().optional(),
  serialNumber: z.string().optional(),
  expiryDate: z.string().optional().nullable(),
  // Stored as Decimal(14, 2) / Decimal(5, 2), so extra decimals would be silently rounded.
  rate: z.coerce
    .number()
    .nonnegative("Rate cannot be negative")
    .refine((value) => hasMaxDecimals(value, 2), "Rate can have at most 2 decimal places")
    .optional()
    .nullable(),
  taxPercent: z.coerce
    .number()
    .min(0, "Tax % cannot be negative")
    .max(100, "Tax % cannot exceed 100")
    .refine((value) => hasMaxDecimals(value, 2), "Tax % can have at most 2 decimal places")
    .optional()
    .nullable(),
}).refine((line) => line.quantity > 0 || line.wastageQty > 0, {
  message: "Quantity must be greater than zero",
  path: ["quantity"],
});

export const createInwardSchema = z.object({
  date: z.string().min(1, "Date is required"),
  // Next delivery of an earlier inward (same vendor/PO): numbered INW-…/B, /C … Set on create only.
  parentInwardId: z.string().optional().nullable(),
  supplierId: z.string().optional().nullable(),
  purchaseOrderId: z.string().optional().nullable(),
  invoiceNumber: z.string().optional(),
  vehicleId: z.string().optional().nullable(),
  driverId: z.string().optional().nullable(),
  warehouseId: z.string().min(1, "Warehouse is required"),
  remarks: z.string().optional(),
  items: z.array(inwardItemInputSchema).min(1, "Add at least one line item"),
});

export type InwardItemInput = z.infer<typeof inwardItemInputSchema>;
export type CreateInwardInput = z.infer<typeof createInwardSchema>;

// Editing uses the same shape; parentInwardId is ignored (a delivery can't change its set).
export const updateInwardSchema = createInwardSchema;
export type UpdateInwardInput = z.infer<typeof updateInwardSchema>;
