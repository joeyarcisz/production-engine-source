import type { Metadata } from "next";
import { Suspense } from "react";
import RequestAccessForm from "./RequestAccessForm";
import { buildPageMetadata } from "@/lib/seo";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Book a demo or onboarding | Production Engine",
  description:
    "Tell us about your production company, then choose a Production Engine demo or paid onboarding time.",
  path: "/request-access",
});

export default function RequestAccessPage() {
  return (
    <SitePage>
      <SiteNav trialCtaId="request_access_nav_trial" />
      <main className={`${site.container} ${site.intro}`}>
        <div className={site.formSplit}>
          <div>
            <p className={site.kicker}>Talk to us first</p>
            <h1 className={site.pageTitle}>Book a demo or onboarding</h1>
            <p className={site.lead}>
              Tell us what you need and we&apos;ll send you to the right
              calendar. Anyone can book a demo. Onboarding is for paid Studio
              and Company workspaces: use the email on your workspace, and you
              won&apos;t need to sign in.
            </p>
          </div>
          <div className={`${site.sheet} ${site.formSheet}`}>
            <Suspense fallback={null}>
              <RequestAccessForm />
            </Suspense>
          </div>
        </div>
      </main>
      <SiteFooter trialCtaId="request_access_footer_trial" />
    </SitePage>
  );
}
