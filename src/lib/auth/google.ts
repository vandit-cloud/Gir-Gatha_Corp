import "server-only";
import { env } from "@/lib/env";
import { verifyGoogleIdTokenClaims, type GoogleProfile } from "@/lib/auth/google-claims";

/**
 * "Continue with Google" — OAuth 2.0 authorization-code flow against Google's
 * endpoints directly (no extra library). The ID token is taken from Google's
 * token endpoint over TLS in a server-to-server call, so its claims are checked
 * (issuer, audience, expiry, verified email) without a separate signature check,
 * as Google's OpenID Connect docs allow for tokens obtained this way.
 */

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

export const GOOGLE_STATE_COOKIE = "g_oauth_state";

export function isGoogleAuthEnabled(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function googleRedirectUri(): string {
  return `${env.APP_BASE_URL.replace(/\/$/, "")}/api/auth/google/callback`;
}

export function googleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `${AUTH_ENDPOINT}?${params}`;
}

/** Exchanges the authorization code for tokens and returns the verified Google profile. */
export async function fetchGoogleProfile(code: string): Promise<GoogleProfile> {
  const res = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status}).`);

  const body = (await res.json()) as { id_token?: string };
  if (!body.id_token) throw new Error("Google did not return an ID token.");

  const [, payload] = body.id_token.split(".");
  if (!payload) throw new Error("Malformed Google ID token.");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  return verifyGoogleIdTokenClaims(claims, env.GOOGLE_CLIENT_ID, Date.now());
}
