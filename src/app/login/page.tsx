import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { COMPANY_LOGO_PATH, COMPANY_NAME, COMPANY_NAME_PRIMARY, COMPANY_NAME_SECONDARY } from "@/lib/brand";
import { LoginForm } from "@/components/auth/login-form";
import { getSessionUser } from "@/lib/auth/session";
import { isGoogleAuthEnabled } from "@/lib/auth/google";

/** Outcomes of the Google sign-in/sign-up round-trip, passed back as ?error=. */
const GOOGLE_NOTICES: Record<string, { tone: "error" | "info"; text: string }> = {
  signup_pending: {
    tone: "info",
    text: "Thanks for signing up! Your account is waiting for an administrator to approve it. You can sign in once it is activated.",
  },
  account_inactive: {
    tone: "info",
    text: "Your account is not active yet — it is waiting for admin approval or has been deactivated. Please contact your administrator.",
  },
  google_cancelled: { tone: "error", text: "Google sign-in was cancelled." },
  google_failed: { tone: "error", text: "Google sign-in failed. Please try again." },
  google_unavailable: { tone: "error", text: "Google sign-in is not configured on this server." },
};

export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Only a session that is actually valid skips the login page; an expired or
  // revoked cookie lands here and can simply sign in again.
  if (await getSessionUser()) redirect("/dashboard");

  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const notice = typeof sp.error === "string" ? GOOGLE_NOTICES[sp.error] : undefined;

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center space-y-3 text-center">
          <Image
            src={COMPANY_LOGO_PATH}
            alt={`${COMPANY_NAME} logo`}
            width={112}
            height={112}
            priority
            className="rounded-full shadow-md"
          />
          <div className="space-y-1">
            <h1 className="text-2xl font-bold uppercase tracking-wide text-[#4A2A17] dark:text-[#E3C9A0]">
              {COMPANY_NAME_PRIMARY}
              <span className="block text-base font-semibold tracking-[0.18em] text-[#A9824C]">
                {COMPANY_NAME_SECONDARY}
              </span>
            </h1>
            <p className="text-sm text-muted-foreground">Sign in to your account to continue.</p>
          </div>
        </div>
        <LoginForm next={next} googleEnabled={isGoogleAuthEnabled()} notice={notice} />
        <p className="text-center text-xs text-muted-foreground">
          <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
            Privacy Policy
          </Link>
        </p>
        {process.env.NODE_ENV !== "production" && (
          <p className="text-center text-xs text-muted-foreground">
            Development credentials: any seeded user email, password{" "}
            <code className="font-mono">DevPass!2026</code>
          </p>
        )}
      </div>
    </div>
  );
}
