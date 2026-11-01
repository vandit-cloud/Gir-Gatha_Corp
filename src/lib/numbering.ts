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

/**
 * Number for the next follow-up delivery of an inward: INW-2026-000045 -> INW-2026-000045/B,
 * then /C … /Z, /AA … The first inward is delivery "A", so follow-ups start at B.
 * `existing` are the follow-up numbers already issued under the same first inward; the
 * next letter comes after the highest one, so a deleted follow-up never makes a letter repeat
 * out of order (a deleted last one is simply reused).
 */
export function followUpInwardNumber(rootNumber: string, existing: readonly string[]): string {
  const toIndex = (letters: string) => [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
  const toLetters = (index: number) => {
    let out = "";
    for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    return out;
  };
  const prefix = `${rootNumber}/`;
  const highest = existing
    .filter((num) => num.startsWith(prefix) && /^[A-Z]+$/.test(num.slice(prefix.length)))
    .reduce((max, num) => Math.max(max, toIndex(num.slice(prefix.length))), 1); // 1 = "A", the first inward
  return `${prefix}${toLetters(highest + 1)}`;
}
