import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_OUTWARD_ORDER_ID, SETTING_KEYS } from "@/lib/validators/settings";

/**
 * The Order ID every new delivery challan gets: the one set in Settings, or JOSP/476 until a
 * Super Admin sets one. Staff no longer type it, so it can't be mistyped.
 */
export async function getOutwardOrderId(db: Prisma.TransactionClient = prisma): Promise<string> {
  const row = await db.systemSetting.findUnique({ where: { key: SETTING_KEYS.OUTWARD_ORDER_ID } });
  const value = typeof row?.value === "string" ? row.value.trim() : "";
  return value || DEFAULT_OUTWARD_ORDER_ID;
}
