import { z } from "zod";

export const WASTE_REASON_LABELS: Record<string, string> = {
  DAMAGED: "Damaged",
  ROTTEN: "Rotten",
  QUALITY_REJECTION: "Quality Rejection",
  HANDLING_DAMAGE: "Handling Damage",
  EXPIRED: "Expired",
  OTHER: "Other",
};

/** Where a wastage row came from (Wastage.stage), as the Wastage page names it. */
export const WASTAGE_SOURCE_LABELS: Record<string, string> = {
  INWARD: "Inward",
  WAREHOUSE: "Disposal",
  SORTING: "Sorting",
};

export const GRADE_LABELS: Record<string, string> = {
  RAW: "Raw",
  GRADE_A: "Grade A",
  GRADE_B: "Grade B",
  GRADE_C: "Grade C",
  OTHER: "Other",
};

export const wastageDecisionSchema = z.object({
  id: z.string().min(1),
  comment: z.string().optional().or(z.literal("")),
});
