import { z } from "zod";

// Blank input means "not filled in" rather than zero crates.
const optionalCrates = z.preprocess(
  (v) => (v === "" || v == null ? undefined : v),
  z.coerce.number().int("Crates must be a whole number").min(0, "Crates cannot be negative").max(100000, "Crates looks too large").optional(),
);

export const outwardItemInputSchema = z.object({
  itemId: z.string().min(1, "Item is required"),
  requestedQty: z.coerce.number().positive("Quantity must be greater than zero"),
  unit: z.string().min(1, "Unit is required"),
  batchNumber: z.string().optional(),
  serialNumber: z.string().optional(),
  crates: optionalCrates,
  /** Where this line is delivered (optional); lines are grouped by it on the challan. */
  location: z.string().max(200, "Location is too long").optional(),
});

export const createOutwardSchema = z.object({
  date: z.string().min(1, "Date is required"),
  department: z.string().optional(),
  project: z.string().optional(),
  warehouseId: z.string().min(1, "Warehouse is required"),
  vehicleId: z.string().optional().nullable(),
  driverId: z.string().optional().nullable(),
  destination: z.string().optional(),
  deliveryAddress: z.string().optional(),
  billingAddress: z.string().optional(),
  sealNumber: z.string().optional(),
  kitchen: z.string().max(200, "Kitchen is too long").optional(),
  crates: optionalCrates,
  setTemp: z.string().optional(),
  displayTemp: z.string().optional(),
  departureTemp: z.string().optional(),
  /** Print the Summary table on a challan with 2+ locations; on unless unticked. */
  showSummary: z.boolean().optional(),
  receiver: z.string().optional(),
  purpose: z.string().optional(),
  remarks: z.string().optional(),
  items: z.array(outwardItemInputSchema).min(1, "Add at least one line item"),
});

export type OutwardItemInput = z.infer<typeof outwardItemInputSchema>;
export type CreateOutwardInput = z.infer<typeof createOutwardSchema>;

export const updateOutwardSchema = createOutwardSchema;
export type UpdateOutwardInput = z.infer<typeof updateOutwardSchema>;

export const deliveryAddressSchema = z.object({
  address: z.string().trim().min(1, "Address is required").max(500, "Address is too long"),
});

/** Bulk actions on the Stock Outward list, in menu order. approveAndIssue runs every remaining step. */
export type BulkOutwardOperation = "submit" | "approve" | "issue" | "approveAndIssue";
export type BulkStep = "submit" | "approve" | "issue";
export type BulkOutwardResult = {
  done: string[];
  failed: { outwardNumber: string; reason: string }[];
};
