import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  FILM_INCENTIVES_BASE_PATH,
  formatDate,
  getIncentivePage,
  incentiveCanonical,
  incentivePages,
  incentivePath,
  type IncentivePage,
} from "@/lib/production-incentives";
import { defaultShareImages } from "@/lib/seo";
import resources from "../../resources.module.css";
import { HandbookCta, HandbookSectionView } from "../../handbook/handbook-components";
import local from "../../handbook/handbook.module.css";

type PageProps = {
  params: Promise<{ slug: string }> | { slug: string };
};

const ORIGIN = "https://production-engine.com";
const HUB_URL = `${ORIGIN}${FILM_INCENTIVES_BASE_PATH}`;
/** The day the state incentive pages first went live. Fixed, so a later
 * review moves only the modified date. */
const INCENTIVES_PUBLISHED = "2026-12-03";

export const dynamicParams = false;

export function generateStaticParams() {
  return incentivePages.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = getIncentivePage(slug);
  if (!page) {
    return {
      title: "State Incentive Not Found | Production Engine",
      robots: { index: false, follow: false },
    };
  }
  const canonical = incentiveCanonical(page.slug);
  return {
    title: `${page.metaTitle} | Production Engine`,
    description: page.description,
    alternates: { canonical },
    robots: { index: true, follow: true },
    openGraph: {
      type: "article",
      url: canonical,
      title: page.metaTitle,
      description: page.description,
      siteName: "Production Engine",
      publishedTime: INCENTIVES_PUBLISHED,
      modifiedTime: page.updated,
      images: defaultShareImages(),
    },
    twitter: {
      card: "summary_large_image",
      title: page.metaTitle,
      description: page.description,
      images: defaultShareImages(),
    },
  };
}

function jsonLdFor(page: IncentivePage) {
  const canonical = incentiveCanonical(page.slug);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: page.metaTitle,
        description: page.description,
        url: canonical,
        datePublished: INCENTIVES_PUBLISHED,
        dateModified: page.updated,
        isPartOf: { "@type": "CollectionPage", name: "State film incentives", url: HUB_URL },
        citation: page.sources.map((source) => ({
          "@type": "CreativeWork",
          name: source.title,
          url: source.url,
          publisher: { "@type": "Organization", name: source.publisher },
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
          { "@type": "ListItem", position: 3, name: "State film incentives", item: HUB_URL },
          { "@type": "ListItem", position: 4, name: page.shortName, item: canonical },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: page.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      },
    ],
  };
}

function EstimatorAside({ page }: { page: IncentivePage }) {
  return (
    <aside className={local.fits} aria-labelledby="incentive-estimator-title">
      <h2 id="incentive-estimator-title" className={local.fitsTitle}>
        Price the shoot first
      </h2>
      <p className={local.fitsBody}>{page.estimatorPrompt}</p>
      <GrowthLink
        href="/estimator"
        ctaId="film_incentive_estimator"
        eventName="estimator_handoff"
        eventProperties={{ cta_position: "film_incentive_aside" }}
        className={site.textLink}
      >
        Open the estimator{" "}
        <span className={site.arrow} aria-hidden>
          →
        </span>
      </GrowthLink>
    </aside>
  );
}

export default async function IncentivePageRoute({ params }: PageProps) {
  const { slug } = await params;
  const page = getIncentivePage(slug);
  if (!page) notFound();

  const related = page.related
    .map((relatedSlug) => getIncentivePage(relatedSlug))
    .filter((other): other is IncentivePage => other !== undefined);

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLdFor(page)) }}
      />
      <SiteNav trialCtaId="film_incentive_nav_trial" />
      <main>
        <article>
          <header className={`${site.container} ${site.intro}`}>
            <nav aria-label="Breadcrumb">
              <ol className={site.crumbs}>
                <li>
                  <GrowthLink href={RESOURCE_BASE_PATH} ctaId="breadcrumb_resources" track={false}>
                    Field guides
                  </GrowthLink>
                </li>
                <li>
                  <GrowthLink
                    href={FILM_INCENTIVES_BASE_PATH}
                    ctaId="breadcrumb_film_incentives"
                    track={false}
                  >
                    State film incentives
                  </GrowthLink>
                </li>
                <li>{page.shortName}</li>
              </ol>
            </nav>
            <h1 className={resources.guideTitle}>{page.title}</h1>
            <p className={site.lead}>{page.dek}</p>
            <p className={local.meta}>
              Updated <time dateTime={page.updated}>{formatDate(page.updated)}</time>
            </p>
          </header>

          <div className={`${site.container} ${local.articleBody}`}>
            {page.sections.map((section, index) => (
              <div key={section.id}>
                <HandbookSectionView section={section} />
                {index === 0 ? <EstimatorAside page={page} /> : null}
              </div>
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
                {page.faqs.map((faq) => (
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
                {page.sources.map((source) => (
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

            <section
              id="more-film-incentives"
              aria-labelledby="more-film-incentives-heading"
              className={`${local.section} ${local.moreWrap}`}
            >
              <h2 id="more-film-incentives-heading" className={site.splitTitle}>
                More states
              </h2>
              <ul className={site.index}>
                {related.map((other) => (
                  <li key={other.slug}>
                    <GrowthLink
                      href={incentivePath(other.slug)}
                      ctaId="film_incentive_more"
                      track={false}
                      className={site.indexLink}
                    >
                      <span className={site.indexTitle}>{other.shortName}</span>
                      <span className={site.indexDek}>{other.description}</span>
                      <span className={site.indexArrow} aria-hidden>
                        →
                      </span>
                    </GrowthLink>
                  </li>
                ))}
              </ul>
              <div className={local.hubLink}>
                <Link href={FILM_INCENTIVES_BASE_PATH} className={site.textLink}>
                  All state film incentives{" "}
                  <span className={site.arrow} aria-hidden>
                    →
                  </span>
                </Link>
              </div>
            </section>
          </div>

          <HandbookCta
            position="end_page"
            trialCtaId="film_incentive_end_trial"
            estimatorCtaId="film_incentive_end_estimator"
            headingId="film-incentive-end-cta"
          />
        </article>
      </main>
      <SiteFooter trialCtaId="film_incentive_footer_trial" />
    </SitePage>
  );
}
