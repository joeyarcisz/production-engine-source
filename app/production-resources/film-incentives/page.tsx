import type { Metadata } from "next";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  FILM_INCENTIVES_BASE_PATH,
  formatDate,
  incentiveCanonical,
  incentivePages,
  incentivePath,
  incentivesHub,
} from "@/lib/production-incentives";
import { defaultShareImages } from "@/lib/seo";
import resources from "../resources.module.css";
import { HandbookCta, HandbookSectionView } from "../handbook/handbook-components";
import local from "../handbook/handbook.module.css";

const ORIGIN = "https://production-engine.com";
const canonical = `${ORIGIN}${FILM_INCENTIVES_BASE_PATH}`;
const title = incentivesHub.metaTitle;
const description = incentivesHub.description;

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

export default function FilmIncentivesHubPage() {
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: title,
        description,
        url: canonical,
        dateModified: incentivesHub.updated,
        isPartOf: { "@type": "WebSite", name: "Production Engine", url: ORIGIN },
        hasPart: incentivePages.map((page) => ({
          "@type": "WebPage",
          name: page.title,
          url: incentiveCanonical(page.slug),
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
          { "@type": "ListItem", position: 3, name: "State film incentives", item: canonical },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: incentivesHub.faqs.map((faq) => ({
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
      <SiteNav trialCtaId="film_incentives_hub_nav_trial" />
      <main>
        <header className={`${site.container} ${site.intro}`}>
          <nav aria-label="Breadcrumb">
            <ol className={site.crumbs}>
              <li>
                <GrowthLink href={RESOURCE_BASE_PATH} ctaId="breadcrumb_resources" track={false}>
                  Field guides
                </GrowthLink>
              </li>
              <li>State film incentives</li>
            </ol>
          </nav>
          <h1 className={resources.guideTitle}>{incentivesHub.title}</h1>
          <p className={site.lead}>{incentivesHub.dek}</p>
          <p className={local.meta}>
            Updated <time dateTime={incentivesHub.updated}>{formatDate(incentivesHub.updated)}</time>
          </p>
        </header>

        <div className={`${site.container} ${local.articleBody}`}>
          <section aria-labelledby="states-heading" className={local.section}>
            <h2 id="states-heading" className={site.splitTitle}>
              States
            </h2>
            <ul className={site.index}>
              {incentivePages.map((page) => (
                <li key={page.slug}>
                  <GrowthLink
                    href={incentivePath(page.slug)}
                    ctaId="film_incentive_card"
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

          {incentivesHub.sections.map((section) => (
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
              {incentivesHub.faqs.map((faq) => (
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
            <p className={site.faqAnswer}>
              The main source for each state. Every state&apos;s page lists all of its sources.
            </p>
            <ol className={local.sourceList}>
              {incentivesHub.sources.map((source) => (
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
          trialCtaId="film_incentives_hub_trial"
          estimatorCtaId="film_incentives_hub_estimator"
          headingId="film-incentives-hub-cta"
        />
      </main>
      <SiteFooter trialCtaId="film_incentives_hub_footer_trial" />
    </SitePage>
  );
}
