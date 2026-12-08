import type { Metadata } from "next";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  CALCULATORS_BASE_PATH,
  calculatorCanonical,
  calculatorPages,
  calculatorPath,
} from "@/lib/production-calculators";
import { defaultShareImages } from "@/lib/seo";
import { HandbookCta } from "../handbook/handbook-components";

const ORIGIN = "https://production-engine.com";
const canonical = `${ORIGIN}${CALCULATORS_BASE_PATH}`;
const title = "Free Film Crew Calculators: Overtime, Meals, Crew Cost";
const description =
  "Free calculators for film and video crews: day rate to hourly with overtime, meal penalties, and a crew budget with fringe. Enter your own rates. No sign-up.";

export const metadata: Metadata = {
  title: `${title} | Production Engine`,
  description,
  alternates: { canonical },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    url: canonical,
    title,
    description,
    siteName: "Production Engine",
    images: defaultShareImages(),
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: defaultShareImages(),
  },
};

export default function CalculatorsHubPage() {
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: title,
        description,
        url: canonical,
        isPartOf: { "@type": "WebSite", name: "Production Engine", url: ORIGIN },
        hasPart: calculatorPages.map((page) => ({
          "@type": "WebPage",
          name: page.title,
          url: calculatorCanonical(page.slug),
          dateModified: page.updated,
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Production Engine", item: ORIGIN },
          {
            "@type": "ListItem",
            position: 2,
            name: "Production Operations Field Guides",
            item: `${ORIGIN}${RESOURCE_BASE_PATH}`,
          },
          { "@type": "ListItem", position: 3, name: "Free calculators", item: canonical },
        ],
      },
    ],
  };

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }}
      />
      <SiteNav trialCtaId="calculators_hub_nav_trial" />
      <main>
        <header className={`${site.container} ${site.intro}`}>
          <nav aria-label="Breadcrumb">
            <ol className={site.crumbs}>
              <li>
                <GrowthLink href={RESOURCE_BASE_PATH} ctaId="breadcrumb_resources" track={false}>
                  Field guides
                </GrowthLink>
              </li>
              <li>Free calculators</li>
            </ol>
          </nav>
          <h1 className={site.pageTitle}>Free crew calculators</h1>
          <p className={site.lead}>
            Work out overtime, meal penalties and a crew budget for a shoot. You
            enter your own rates; the pages have none built in. Nothing you type
            is sent anywhere or saved.
          </p>
          <p className={site.leadNote}>
            Every rule preset links to the official page it comes from, with the
            date it was last checked.
          </p>
        </header>

        <div className={`${site.container} ${site.section}`}>
          <ul className={site.index}>
            {calculatorPages.map((page) => (
              <li key={page.slug}>
                <GrowthLink
                  href={calculatorPath(page.slug)}
                  ctaId={`calculator_card_${page.kind}`}
                  track={false}
                  className={site.indexLink}
                >
                  <span className={site.indexTitle}>{page.title}</span>
                  <span className={site.indexDek}>{page.description}</span>
                  <span className={site.indexArrow} aria-hidden>
                    →
                  </span>
                </GrowthLink>
              </li>
            ))}
          </ul>
        </div>

        <HandbookCta
          position="hub"
          trialCtaId="calculators_hub_trial"
          estimatorCtaId="calculators_hub_estimator"
          headingId="calculators-hub-cta"
        />
      </main>
      <SiteFooter trialCtaId="calculators_hub_footer_trial" />
    </SitePage>
  );
}
