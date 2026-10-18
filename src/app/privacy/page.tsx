import Link from "next/link";
import { CompanyBrand } from "@/components/shared/company-brand";
import { COMPANY_NAME, PRIVACY_CONTACT_EMAIL } from "@/lib/brand";

export const metadata = { title: "Privacy Policy" };

const LAST_UPDATED = "18 October 2026";

/** Public privacy policy (linked from the login page and Google's OAuth consent screen). */
export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-muted/40 px-4 py-10">
      <article className="mx-auto max-w-2xl space-y-6 rounded-lg border bg-background p-6 text-sm leading-relaxed sm:p-8">
        <CompanyBrand logoSize={48} />

        <header className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Privacy Policy</h1>
          <p className="text-muted-foreground">Last updated: {LAST_UPDATED}</p>
        </header>

        <p>
          This website is the internal inventory and logistics system of {COMPANY_NAME} (&quot;we&quot;,
          &quot;us&quot;). It is used only by our staff and by people we have given an account. This policy explains
          what personal information the system holds and how it is used.
        </p>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">Information we collect</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>Account details:</strong> your name, email address, role and a securely hashed password.
            </li>
            <li>
              <strong>Google sign-in:</strong> if you choose &quot;Continue with Google&quot;, Google shares your name,
              email address and a Google account identifier with us. We use them only to recognise you and sign you
              in. We do not receive your Google password and do not access your Gmail, Drive, contacts or any other
              Google data.
            </li>
            <li>
              <strong>Sign-in and activity records:</strong> the date and time you sign in, the device and browser
              session, and an audit log of changes you make in the system, kept for security and accountability.
            </li>
            <li>
              <strong>Business records:</strong> information entered by staff in the course of business, such as
              customer, supplier, driver and employee records.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">How we use it</h2>
          <p>
            Only to operate the system: to sign you in, control what you can access, keep business records and audit
            trails, and send you in-app notifications. We do not use your information for advertising and we do not
            sell it.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">Sharing and storage</h2>
          <p>
            We do not share your information with third parties, except the service providers that host the system
            (application hosting, database and file storage), who process it only on our behalf. Sensitive identity
            document numbers are stored encrypted. Data is transferred over encrypted (HTTPS) connections.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">Cookies</h2>
          <p>
            We use only essential cookies: one that keeps you signed in, and a short-lived one that protects the
            Google sign-in process. We do not use tracking or advertising cookies.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">Retention and your choices</h2>
          <p>
            Account information is kept while your account is in use. You can update your name, email and password
            from your profile. To have your account deactivated or your personal information corrected or removed,
            contact us. Some records may be kept where required for legal, tax or audit purposes.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">Contact</h2>
          <p>
            Questions about this policy:{" "}
            <a className="font-medium underline underline-offset-2" href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>
              {PRIVACY_CONTACT_EMAIL}
            </a>
          </p>
        </section>

        <p className="border-t pt-4">
          <Link href="/login" className="font-medium underline underline-offset-2">
            Back to sign in
          </Link>
        </p>
      </article>
    </div>
  );
}
