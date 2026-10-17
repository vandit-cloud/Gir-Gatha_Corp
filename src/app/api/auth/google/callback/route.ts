import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth/session";
import { hashPassword } from "@/lib/auth/password";
import { generateToken } from "@/lib/crypto";
import { writeAuditLog } from "@/lib/audit";
import { notifyRoleByName } from "@/lib/services/notifications";
import { GOOGLE_STATE_COOKIE, fetchGoogleProfile, isGoogleAuthEnabled } from "@/lib/auth/google";

/** Role given to Google sign-ups until an admin approves them: it has no permissions at all. */
const PENDING_ROLE_NAME = "Pending Approval";

function sameState(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Only same-app paths are honoured, so a crafted ?next= can't send users off-site (mirrors loginAction). */
function safeNextPath(next: unknown): string {
  if (typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/login")) {
    return next;
  }
  return "/dashboard";
}

export async function GET(request: NextRequest) {
  if (!isGoogleAuthEnabled()) redirect("/login?error=google_unavailable");

  const jar = await cookies();
  const saved = jar.get(GOOGLE_STATE_COOKIE)?.value;
  jar.delete({ name: GOOGLE_STATE_COOKIE, path: "/api/auth/google" });

  const params = request.nextUrl.searchParams;
  // User pressed "Cancel" on Google's screen.
  if (params.get("error")) redirect("/login?error=google_cancelled");

  let savedState: { state?: string; next?: string } = {};
  try {
    savedState = saved ? JSON.parse(saved) : {};
  } catch {
    // fall through to the state check below
  }
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state || !savedState.state || !sameState(state, savedState.state)) {
    redirect("/login?error=google_failed");
  }

  let profile;
  try {
    profile = await fetchGoogleProfile(code);
  } catch (error) {
    console.error("Google sign-in failed:", error);
    redirect("/login?error=google_failed");
  }

  const user = await prisma.user.findUnique({ where: { email: profile.email } });

  if (!user) {
    // Sign-up: create a locked account that an administrator must approve.
    const pendingRole = await prisma.role.upsert({
      where: { name: PENDING_ROLE_NAME },
      update: {},
      create: {
        name: PENDING_ROLE_NAME,
        description: "Google sign-ups awaiting admin approval. Has no permissions — assign a real role when activating.",
        isSystem: true,
      },
    });
    const created = await prisma.user.create({
      data: {
        name: profile.name,
        email: profile.email,
        // Random, never-revealed password: this account signs in with Google (an admin can set a password later).
        passwordHash: await hashPassword(generateToken()),
        roleId: pendingRole.id,
        isActive: false,
      },
    });
    await writeAuditLog({
      userId: created.id,
      action: "USER_CREATE",
      entityType: "User",
      entityId: created.id,
      newValues: { email: created.email, name: created.name, method: "google_signup", isActive: false },
    });
    await notifyRoleByName("Super Admin", {
      type: "PENDING_APPROVAL",
      title: "New sign-up awaiting approval",
      message: `${created.name} (${created.email}) signed up with Google. Assign a role and activate the account in Users.`,
      entityType: "User",
      entityId: created.id,
    });
    redirect("/login?error=signup_pending");
  }

  if (!user.isActive) {
    await writeAuditLog({ action: "LOGIN_FAILED", entityType: "User", entityId: user.email, newValues: { method: "google" } });
    redirect("/login?error=account_inactive");
  }

  await createSession(user.id);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await writeAuditLog({ userId: user.id, action: "LOGIN", entityType: "User", entityId: user.id, newValues: { method: "google" } });

  redirect(safeNextPath(savedState.next));
}
