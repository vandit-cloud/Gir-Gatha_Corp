import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { generateToken } from "@/lib/crypto";
import { GOOGLE_STATE_COOKIE, googleAuthUrl, isGoogleAuthEnabled } from "@/lib/auth/google";

/** Starts "Continue with Google": remembers a CSRF state (+ where to return) and sends the user to Google. */
export async function GET(request: NextRequest) {
  if (!isGoogleAuthEnabled()) redirect("/login?error=google_unavailable");

  const state = generateToken();
  const next = request.nextUrl.searchParams.get("next") ?? "";

  const jar = await cookies();
  jar.set(GOOGLE_STATE_COOKIE, JSON.stringify({ state, next }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // lax: the cookie must come back on Google's top-level redirect to our callback.
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 10 * 60,
  });

  redirect(googleAuthUrl(state));
}
