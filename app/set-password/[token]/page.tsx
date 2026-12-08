import type { Metadata } from "next";
import Link from "next/link";
import { verifyPasswordResetToken } from "@/lib/password-recovery";
import SetPasswordForm from "./SetPasswordForm";
import { AuthPage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";

export const metadata: Metadata = {
  title: "Set your password | Production Engine",
  robots: { index: false, follow: false },
};

export default async function SetPasswordPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const result = await verifyPasswordResetToken(token);
  if (!result.ok) return <BadTokenView reason={result.reason} />;
  return (
    <AuthPage
      title="Set your password"
      lead="Pick something you'll remember. We'll sign you in automatically once it's set."
    >
      <SetPasswordForm token={token} />
    </AuthPage>
  );
}

function BadTokenView({
  reason,
}: {
  reason: "not_found" | "expired" | "used";
}) {
  const copy = {
    not_found: {
      title: "Link not recognized",
      body: "This password reset link isn't valid. It may have been mistyped or replaced by a newer one.",
    },
    expired: {
      title: "This link has expired",
      body: "This link no longer works. Request a fresh one to continue.",
    },
    used: {
      title: "Link already used",
      body: "This link has already been used to set a password. Request a new link if you still cannot sign in.",
    },
  }[reason];
  return (
    <AuthPage
      title={copy.title}
      aside={
        <p className={site.authAside}>
          <Link href="/sign-in" className={site.inlineLink}>
            Sign in
          </Link>
        </p>
      }
    >
      <div className={site.form}>
        <p className={site.formText}>{copy.body}</p>
        <Link
          href="/app/forgot-password"
          className={`${site.button} ${site.buttonPrimary} ${site.buttonBlock}`}
        >
          Request new link
        </Link>
      </div>
    </AuthPage>
  );
}
