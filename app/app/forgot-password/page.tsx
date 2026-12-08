import type { Metadata } from "next";
import Link from "next/link";
import ForgotPasswordForm from "./ForgotPasswordForm";
import { AuthPage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";

export const metadata: Metadata = {
  title: "Reset password · Production Engine",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <AuthPage
      title="Reset your password"
      aside={
        <p className={site.authAside}>
          <Link href="/sign-in" className={site.inlineLink}>
            Back to sign in
          </Link>
        </p>
      }
    >
      <ForgotPasswordForm />
    </AuthPage>
  );
}
