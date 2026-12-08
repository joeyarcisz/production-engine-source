import type { Metadata } from "next";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  TEMPLATES_BASE_PATH,
  productionTemplatePages,
  templateCanonical,
  templatePath,
} from "@/lib/production-templates";
import { defaultShareImages } from "@/lib/seo";
import { HandbookCta } from "../handbook/handbook-components";

const ORIGIN = "https://production-engine.com";
const canonical = `${ORIGIN}${TEMPLATES_BASE_PATH}`;
const title = "Free Video Production Templates (Excel and PDF)";
const description =
  "Free templates for commercial and video production: a call sheet, a creative brief, a change order and a certificate of insurance request. Excel or PDF, no sign-up.";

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

export default function ProductionTemplatesHubPage() {
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: title,
        description,
        url: canonical,
        isPartOf: { "@type": "WebSite", name: "Production Engine", url: ORIGIN },
        hasPart: productionTemplatePages.map((page) => ({
          "@type": "WebPage",
          name: page.title,
          url: templateCanonical(page.slug),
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
          { "@type": "ListItem", position: 3, name: "Free templates", item: canonical },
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
      <SiteNav trialCtaId="templates_hub_nav_trial" />
      <main>
        <header className={`${site.container} ${site.intro}`}>
          <nav aria-label="Breadcrumb">
            <ol className={site.crumbs}>
              <li>
                <GrowthLink href={RESOURCE_BASE_PATH} ctaId="breadcrumb_resources" track={false}>
                  Field guides
                </GrowthLink>
              </li>
              <li>Free templates</li>
            </ol>
          </nav>
          <h1 className={site.pageTitle}>Free production templates</h1>
          <p className={site.lead}>
            Working documents for commercial and video production. Each one
            downloads as an Excel file, or fills in on the page and saves as a
            PDF. No sign-up and no email address.
          </p>
          <p className={site.leadNote}>
            Each template has the same fields as the matching document in
            Production Engine&apos;s document library.
          </p>
        </header>

        <div className={`${site.container} ${site.section}`}>
          <ul className={site.index}>
            {productionTemplatePages.map((page) => (
              <li key={page.slug}>
                <GrowthLink
                  href={templatePath(page.slug)}
                  ctaId={`template_card_${page.slug}`}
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
          trialCtaId="templates_hub_trial"
          estimatorCtaId="templates_hub_estimator"
          headingId="templates-hub-cta"
        />
      </main>
      <SiteFooter trialCtaId="templates_hub_footer_trial" />
    </SitePage>
  );
}
