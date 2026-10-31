import { Prisma, WastageReason, WastageStage } from "@prisma/client";
import { nextDocumentNumber } from "@/lib/numbering";

type WastageLine = { itemId: string; wastageQty: Prisma.Decimal | number | string };

function sumByItem(lines: readonly WastageLine[]) {
  const totals = new Map<string, Prisma.Decimal>();
  for (const line of lines) {
    totals.set(line.itemId, (totals.get(line.itemId) ?? new Prisma.Decimal(0)).plus(new Prisma.Decimal(line.wastageQty)));
  }
  return totals;
}

/**
 * Logs what changed in a received inward's Wastage boxes on the Wastage page, one
 * INWARD row per item: +10 when 10 is first entered, +5 when it is raised to 15, -3 when
 * lowered. A log only — it moves no stock (wastage comes out of the vendor's delivery).
 * Pass the lines as they were before (none, when the inward is first received) and after.
 */
export async function logInwardWastageChanges(
  tx: Prisma.TransactionClient,
  params: {
    inward: { id: string; warehouseId: string; supplierId: string | null };
    userId: string;
    before: readonly WastageLine[];
    after: readonly WastageLine[];
  },
) {
  const before = sumByItem(params.before);
  const after = sumByItem(params.after);
  const itemIds = [...new Set([...before.keys(), ...after.keys()])].sort();

  for (const itemId of itemIds) {
    const change = (after.get(itemId) ?? new Prisma.Decimal(0)).minus(before.get(itemId) ?? 0);
    if (change.isZero()) continue;
    await tx.wastage.create({
      data: {
        wastageNumber: await nextDocumentNumber(tx, "WASTAGE"),
        stage: WastageStage.INWARD,
        itemId,
        warehouseId: params.inward.warehouseId,
        supplierId: params.inward.supplierId,
        inwardId: params.inward.id,
        quantity: change,
        reason: WastageReason.OTHER,
        date: new Date(),
        recordedById: params.userId,
      },
    });
  }
}
