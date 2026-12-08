import type { Metadata } from "next";
import Link from "next/link";
import EstimatorClient from "./EstimatorClient";
import { buildPageMetadata } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";

const description =
  "Sample estimates from Production Engine's AI estimator: real production briefs, each priced three ways (Minimum, Right, Premium) with every line item shown.";

// Public page of sample estimates, linked from the homepage, the footer and the
// resource pages (PR #1087). It follows the shared marketing gate
// (MARKETING_INDEXABLE in lib/seo.ts) like every other marketing page, so no
// robots override is passed here.
export const metadata: Metadata = buildPageMetadata({
  title: "Estimator | Production Engine",
  description,
  path: "/estimator",
});

export default function EstimatorPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: "Production Engine AI Estimator: sample estimates",
    description,
  };

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <SiteNav trialCtaId="estimator_nav_trial" />
      <main>
        <header className={`${site.container} ${site.intro}`}>
          <p className={site.kicker}>Sample estimates</p>
          <h1 className={site.pageTitle}>AI Estimator</h1>
          <p className={site.lead}>
            Three real production briefs and what the estimator returned for
            each: three client-ready paths (Minimum, Right, Premium), every
            line item and total shown. Pick a brief to read its estimate.
          </p>
        </header>
        <div className={`${site.container} ${site.toolSection}`}>
          <EstimatorClient />
        </div>
        <p className={`${site.container} ${site.note}`}>
          <Link href="/production-resources/handbook/how-much-does-a-commercial-cost" className={site.inlineLink}>
            How much does a commercial cost?
          </Link>
        </p>
      </main>
      <SiteFooter trialCtaId="estimator_footer_trial" />
    </SitePage>
  );
}
