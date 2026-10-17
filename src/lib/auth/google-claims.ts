/** Pure ID-token claim checks for Google sign-in (kept separate so it is unit-testable). */

export type GoogleProfile = { email: string; name: string; sub: string };

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

export function verifyGoogleIdTokenClaims(claims: unknown, clientId: string, nowMs: number): GoogleProfile {
  const c = (claims ?? {}) as Record<string, unknown>;
  if (typeof c.iss !== "string" || !GOOGLE_ISSUERS.includes(c.iss)) throw new Error("Unexpected token issuer.");
  if (c.aud !== clientId) throw new Error("Token was not issued for this app.");
  if (typeof c.exp !== "number" || c.exp * 1000 <= nowMs) throw new Error("Google token has expired.");
  if (typeof c.sub !== "string" || !c.sub) throw new Error("Token has no subject.");
  if (typeof c.email !== "string" || !c.email) throw new Error("Google account has no email address.");
  // Only a Google-verified email may be matched against an existing account.
  if (c.email_verified !== true && c.email_verified !== "true") throw new Error("Google email is not verified.");

  const email = c.email.trim().toLowerCase();
  const name = typeof c.name === "string" && c.name.trim() ? c.name.trim() : email.split("@")[0];
  return { email, name, sub: c.sub };
}
