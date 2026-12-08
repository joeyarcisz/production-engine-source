/**
 * Account settings (native auth). Content-only surface inside the shell:
 * shows the signed-in identity and lets the user change their password (which
 * signs out every other device via the session epoch).
 */
import Link from "next/link";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { getPageTenant } from "@/lib/app-auth";
import { roleHoldsAllSections } from "@/lib/section-permissions";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { TwoStepSignIn } from "./TwoStepSignIn";
import { getMfaStatus } from "@/lib/mfa";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account · Production Engine" };

const heading: React.CSSProperties = {
  fontFamily: "var(--font-heading)",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
};

export default async function AccountPage() {
  const page = await getPageTenant();
  if (!page) {
    return (
      <AdminPaperPage width="narrow">
        <Link href="/sign-in" style={{ color: "var(--color-steel)" }}>
          Sign in to manage your account
        </Link>
      </AdminPaperPage>
    );
  }

  const mfa = page.ctx.userId
    ? await getMfaStatus(page.ctx.userId)
    : { enabled: false, recoveryCodesLeft: 0 };

  return (
    <AdminPaperPage width="narrow">
      <h1 style={{ ...heading, fontSize: 24, margin: 0 }}>Account</h1>

      <dl
        style={{
          marginTop: 20,
          display: "grid",
          gridTemplateColumns: "auto 1fr",
          gap: "8px 24px",
          fontSize: 14,
        }}
      >
        <dt style={{ color: "var(--color-muted)" }}>Signed in as</dt>
        <dd style={{ margin: 0 }}>{page.email}</dd>
        <dt style={{ color: "var(--color-muted)" }}>Your role</dt>
        <dd style={{ margin: 0 }}>{page.ctx.role}</dd>
      </dl>

      {/*
        WHY THIS SENTENCE IS HERE AND WHY IT IS NOT A WARNING.

        `requireSystemPageAdmin()` (lib/system-page.ts) redirects any role below
        admin to this page. A member who clicked Sessions therefore arrived on a
        screen about their password, having asked for something else, with
        nothing anywhere saying why. Silently moving somebody and then not
        explaining it is the most confusing thing the product did.

        It is stated as a plain fact next to the role that causes it, in the
        page's own muted body type, because the member did nothing wrong and an
        alert would say they had. It renders unconditionally for these roles
        rather than keying off the redirect: the guard carries no signal, and a
        member who walked here on purpose is owed the same sentence.
      */}
      {roleHoldsAllSections(page.ctx.role) ? null : (
        <p
          style={{
            margin: "14px 0 0",
            fontSize: 13,
            lineHeight: 1.6,
            color: "var(--color-muted)",
            maxWidth: 440,
          }}
        >
          System, Users, Sessions, Import and Workspace are owner and admin
          screens. Opening one sends you back here, so that is what happened if
          you arrived without meaning to. Ask an owner if you need them.
        </p>
      )}

      <WorkspaceSwitcher />

      <section style={{ marginTop: 36 }}>
        <h2
          style={{
            ...heading,
            fontSize: 16,
            margin: "0 0 6px",
            letterSpacing: "0.06em",
          }}
        >
          Change password
        </h2>
        <p
          style={{
            margin: "0 0 16px",
            fontSize: 13,
            color: "var(--color-muted)",
            maxWidth: 360,
          }}
        >
          Changing your password signs you out of every other device.
        </p>
        <ChangePasswordForm />
      </section>

      <section style={{ marginTop: 36 }}>
        <h2
          style={{
            ...heading,
            fontSize: 16,
            margin: "0 0 6px",
            letterSpacing: "0.06em",
          }}
        >
          Two-step sign-in
        </h2>
        <TwoStepSignIn
          initialEnabled={mfa.enabled}
          initialCodesLeft={mfa.recoveryCodesLeft}
        />
      </section>
    </AdminPaperPage>
  );
}
