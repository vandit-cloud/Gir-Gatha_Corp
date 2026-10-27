import "server-only";
import { Prisma, LedgerTxnType } from "@prisma/client";
import { applyStockMovement } from "@/lib/services/inventory";

type DocumentType = "StockInward" | "StockOutward";

/** The ledger type a document posts when it first moves stock. */
const POSTING_TYPE: Record<DocumentType, LedgerTxnType> = {
  StockInward: LedgerTxnType.INWARD,
  StockOutward: LedgerTxnType.OUTWARD,
};

/**
 * The ledger type that takes back part of a document's posting after an edit
 * lowers it. Reports subtract these (matched on referenceType) from the
 * inward/outward totals, so an edited document counts at its corrected quantity.
 */
export const EDIT_REVERSAL_TYPE: Record<DocumentType, LedgerTxnType> = {
  StockInward: LedgerTxnType.ADJUSTMENT_NEGATIVE,
  StockOutward: LedgerTxnType.ADJUSTMENT_POSITIVE,
};

type StockLine = { itemId: string; warehouseId: string; quantity: Prisma.Decimal | number | string };

function sumByItemAndWarehouse(lines: readonly StockLine[]) {
  const totals = new Map<string, Prisma.Decimal>();
  for (const line of lines) {
    const key = `${line.itemId}|${line.warehouseId}`;
    totals.set(key, (totals.get(key) ?? new Prisma.Decimal(0)).plus(new Prisma.Decimal(line.quantity)));
  }
  return totals;
}

/**
 * Brings the stock a received inward / issued outward has posted in line with its
 * edited lines. Only the net change per item and warehouse is posted: a raise posts
 * more of the document's own type, a cut posts EDIT_REVERSAL_TYPE. Earlier ledger rows
 * stay as they were, so the history shows both the original posting and the correction.
 */
export async function repostDocumentStock(
  tx: Prisma.TransactionClient,
  params: {
    referenceType: DocumentType;
    referenceId: string;
    referenceNumber: string;
    userId: string;
    oldLines: readonly StockLine[];
    newLines: readonly StockLine[];
  },
) {
  const before = sumByItemAndWarehouse(params.oldLines);
  const after = sumByItemAndWarehouse(params.newLines);
  const keys = [...new Set([...before.keys(), ...after.keys()])].sort();

  for (const key of keys) {
    const delta = (after.get(key) ?? new Prisma.Decimal(0)).minus(before.get(key) ?? 0);
    if (delta.isZero()) continue;
    const [itemId, warehouseId] = key.split("|");
    await applyStockMovement(tx, {
      itemId,
      warehouseId,
      transactionType: delta.gt(0) ? POSTING_TYPE[params.referenceType] : EDIT_REVERSAL_TYPE[params.referenceType],
      quantity: delta.abs(),
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      referenceNumber: params.referenceNumber,
      userId: params.userId,
      reason: `Edit of ${params.referenceNumber}`,
    });
  }
}

type LedgerRowKind = { transactionType: string; referenceType: string };

/** How a ledger row counts toward inward totals: +1 for INWARD, -1 for an inward edit's reversal, else 0. */
export function inwardSign(row: LedgerRowKind): number {
  if (row.transactionType === LedgerTxnType.INWARD) return 1;
  return row.transactionType === EDIT_REVERSAL_TYPE.StockInward && row.referenceType === "StockInward" ? -1 : 0;
}

/** How a ledger row counts toward outward totals: +1 for OUTWARD, -1 for an outward edit's reversal, else 0. */
export function outwardSign(row: LedgerRowKind): number {
  if (row.transactionType === LedgerTxnType.OUTWARD) return 1;
  return row.transactionType === EDIT_REVERSAL_TYPE.StockOutward && row.referenceType === "StockOutward" ? -1 : 0;
}

/** Ledger rows that feed inward/outward totals, edit reversals included. Use as an `OR` filter. */
export const INWARD_OUTWARD_LEDGER_FILTER: Prisma.InventoryLedgerWhereInput[] = [
  { transactionType: { in: [LedgerTxnType.INWARD, LedgerTxnType.OUTWARD] } },
  { transactionType: EDIT_REVERSAL_TYPE.StockInward, referenceType: "StockInward" },
  { transactionType: EDIT_REVERSAL_TYPE.StockOutward, referenceType: "StockOutward" },
];
