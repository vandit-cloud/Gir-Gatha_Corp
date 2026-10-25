import type { Prisma, PrismaClient } from "@prisma/client";

type Tx = Prisma.TransactionClient | PrismaClient;

const PREFIXES = {
  STOCK_INWARD: "INW",
  STOCK_OUTWARD: "OUT",
  STOCK_TRANSFER: "TRF",
  STOCK_ADJUSTMENT: "ADJ",
  PURCHASE_ORDER: "PO",
  GATE_ENTRY: "GTI",
  GATE_EXIT: "GTO",
  PROCUREMENT: "PROC",
  PROCUREMENT_BATCH: "BAT",
  SALES_ORDER: "SO",
  TRIP: "TRIP",
  CRATE_RETURN: "CRR",
  WASTAGE: "WST",
} as const;

export type NumberingDoc = keyof typeof PREFIXES;

/**
 * Generates a sequential, human-readable document number like "INW-2026-000123".
 * Must be called inside the same database transaction as the document it numbers,
 * so a rollback also rolls back the sequence increment.
 */
export async function nextDocumentNumber(tx: Tx, doc: NumberingDoc): Promise<string> {
  const year = new Date().getFullYear();
  const key = `${doc}-${year}`;

  const sequence = await tx.numberSequence.upsert({
    where: { key },
    create: { key, lastValue: 1 },
    update: { lastValue: { increment: 1 } },
  });

  const padded = String(sequence.lastValue).padStart(6, "0");
  return `${PREFIXES[doc]}-${year}-${padded}`;
}

/**
 * Hands a deleted document's number back to the sequence, but only if it is the
 * most recently issued one — so the next document reuses it and no gap appears.
 * Older numbers are never reused, since a printed copy may still be in circulation.
 * Call inside the same transaction as the delete. Returns true if released.
 */
export async function releaseDocumentNumber(tx: Tx, doc: NumberingDoc, number: string): Promise<boolean> {
  const match = new RegExp(`^${PREFIXES[doc]}-(\\d{4})-(\\d+)$`).exec(number);
  if (!match) return false;
  const [, year, seq] = match;

  // Conditional decrement: a no-op if a newer number was issued in the meantime.
  const { count } = await tx.numberSequence.updateMany({
    where: { key: `${doc}-${year}`, lastValue: Number(seq) },
    data: { lastValue: { decrement: 1 } },
  });
  return count > 0;
}
