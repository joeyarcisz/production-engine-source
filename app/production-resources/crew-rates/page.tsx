import type { Metadata } from "next";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  CREW_DEPARTMENTS,
  CREW_RATES_BASE_PATH,
  crewRateCanonical,
  crewRatePages,
  crewRatePath,
  crewRatesHub,
} from "@/lib/production-crew-rates";
import { defaultShareImages } from "@/lib/seo";
import resources from "../resources.module.css";
import { HandbookCta, HandbookSectionView } from "../handbook/handbook-components";
import local from "../handbook/handbook.module.css";

const ORIGIN = "https://production-engine.com";
const canonical = `${ORIGIN}${CREW_RATES_BASE_PATH}`;
const title = crewRatesHub.metaTitle;
const description = crewRatesHub.description;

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

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

export default function CrewRatesHubPage() {
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: title,
        description,
        url: canonical,
        dateModified: crewRatesHub.updated,
        isPartOf: { "@type": "WebSite", name: "Production Engine", url: ORIGIN },
        hasPart: crewRatePages.map((page) => ({
          "@type": "WebPage",
          name: page.title,
          url: crewRateCanonical(page.slug),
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
          { "@type": "ListItem", position: 3, name: "Crew day rates", item: canonical },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: crewRatesHub.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      },
    ],
  };

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }}
      />
      <SiteNav trialCtaId="crew_rates_hub_nav_trial" />
      <main>
        <header className={`${site.container} ${site.intro}`}>
          <nav aria-label="Breadcrumb">
            <ol className={site.crumbs}>
              <li>
                <GrowthLink href={RESOURCE_BASE_PATH} ctaId="breadcrumb_resources" track={false}>
                  Field guides
                </GrowthLink>
              </li>
              <li>Crew day rates</li>
            </ol>
          </nav>
          <h1 className={resources.guideTitle}>{crewRatesHub.title}</h1>
          <p className={site.lead}>{crewRatesHub.dek}</p>
          <p className={local.meta}>
            Updated <time dateTime={crewRatesHub.updated}>{formatDate(crewRatesHub.updated)}</time>
          </p>
        </header>

        <div className={`${site.container} ${local.articleBody}`}>
          {CREW_DEPARTMENTS.map((department) => {
            const pages = crewRatePages.filter((page) => page.department === department);
            if (pages.length === 0) return null;
            const headingId = `department-${department.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
            return (
              <section
                key={department}
                aria-labelledby={headingId}
                className={local.section}
              >
                <h2 id={headingId} className={site.splitTitle}>
                  {department}
                </h2>
                <ul className={site.index}>
                  {pages.map((page) => (
                    <li key={page.slug}>
                      <GrowthLink
                        href={crewRatePath(page.slug)}
                        ctaId="crew_rate_card"
                        track={false}
                        className={site.indexLink}
                      >
                        <span className={site.indexTitle}>{page.shortName}</span>
                        <span className={site.indexDek}>{page.description}</span>
                        <span className={site.indexArrow} aria-hidden>
                          →
                        </span>
                      </GrowthLink>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          {crewRatesHub.sections.map((section) => (
            <HandbookSectionView key={section.id} section={section} />
          ))}

          <section
            id="questions"
            aria-labelledby="questions-heading"
            className={`${local.section} ${local.moreWrap}`}
          >
            <h2 id="questions-heading" className={site.splitTitle}>
              Questions producers ask
            </h2>
            <ul className={local.faqList}>
              {crewRatesHub.faqs.map((faq) => (
                <li key={faq.question}>
                  <h3 className={site.faqQuestion}>{faq.question}</h3>
                  <p className={site.faqAnswer}>{faq.answer}</p>
                </li>
              ))}
            </ul>
          </section>

          <section
            id="sources"
            aria-labelledby="sources-heading"
            className={`${local.section} ${local.moreWrap}`}
          >
            <h2 id="sources-heading" className={site.splitTitle}>
              Sources
            </h2>
            <ol className={local.sourceList}>
              {crewRatesHub.sources.map((source) => (
                <li key={source.url}>
                  <a href={source.url} className={site.inlineLink}>
                    {source.title}
                  </a>
                  . {source.publisher}. {source.dated}. Last checked{" "}
                  <time dateTime={source.checked}>{formatDate(source.checked)}</time>.
                </li>
              ))}
            </ol>
          </section>
        </div>

        <HandbookCta
          position="hub"
          trialCtaId="crew_rates_hub_trial"
          estimatorCtaId="crew_rates_hub_estimator"
          headingId="crew-rates-hub-cta"
        />
      </main>
      <SiteFooter trialCtaId="crew_rates_hub_footer_trial" />
    </SitePage>
  );
}
