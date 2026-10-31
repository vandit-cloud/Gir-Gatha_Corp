"use server";

import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth/guard";
import { assertSeparateApprover } from "@/lib/services/approval-policy";
import { writeAuditLog } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/validators/common";
import { actionError } from "@/lib/validators/common";
import { wastageDecisionSchema } from "@/lib/validators/wastage";

export async function approveWastageAction(id: string, comment?: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("WASTAGE_APPROVE");

    const wastage = await prisma.wastage.findUnique({
      where: { id },
      include: { approvals: { where: { decision: "PENDING" }, orderBy: { requestedAt: "desc" }, take: 1 } },
    });
    if (!wastage) return { ok: false, error: "Wastage record not found." };
    const approval = wastage.approvals[0];
    if (!approval) return { ok: false, error: "This wastage record has no pending approval." };
    await assertSeparateApprover(prisma, user.id, [wastage.recordedById, approval.requestedById]);

    await prisma.approval.update({
      where: { id: approval.id },
      data: { decision: "APPROVED", decidedById: user.id, decidedAt: new Date(), comment: comment || undefined },
    });

    await writeAuditLog({
      userId: user.id,
      action: "APPROVE",
      entityType: "Wastage",
      entityId: id,
    });
    revalidatePath("/wastage");
    revalidatePath("/settings/approvals");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}

export async function rejectWastageAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("WASTAGE_APPROVE");
    const { id, comment } = wastageDecisionSchema.parse(input);
    if (!comment) return { ok: false, error: "A reason is required to reject a wastage record." };

    const wastage = await prisma.wastage.findUnique({
      where: { id },
      include: { approvals: { where: { decision: "PENDING" }, orderBy: { requestedAt: "desc" }, take: 1 } },
    });
    if (!wastage) return { ok: false, error: "Wastage record not found." };
    const approval = wastage.approvals[0];
    if (!approval) return { ok: false, error: "This wastage record has no pending approval." };

    await prisma.approval.update({
      where: { id: approval.id },
      data: { decision: "REJECTED", decidedById: user.id, decidedAt: new Date(), comment },
    });

    await writeAuditLog({
      userId: user.id,
      action: "REJECT",
      entityType: "Wastage",
      entityId: id,
      newValues: { comment },
    });
    revalidatePath("/wastage");
    revalidatePath("/settings/approvals");
    return { ok: true, data: undefined };
  } catch (error) {
    return actionError(error);
  }
}
