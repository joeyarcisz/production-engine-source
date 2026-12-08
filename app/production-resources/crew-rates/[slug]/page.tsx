import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  CREW_RATES_BASE_PATH,
  CREW_RATE_TOOLS,
  crewRateCanonical,
  crewRatePages,
  crewRatePath,
  getCrewRatePage,
  type CrewRatePage,
} from "@/lib/production-crew-rates";
import { defaultShareImages } from "@/lib/seo";
import resources from "../../resources.module.css";
import { HandbookCta, HandbookSectionView } from "../../handbook/handbook-components";
import local from "../../handbook/handbook.module.css";

type PageProps = {
  params: Promise<{ slug: string }> | { slug: string };
};

const ORIGIN = "https://production-engine.com";
const HUB_URL = `${ORIGIN}${CREW_RATES_BASE_PATH}`;
/** The day the crew rate pages first went live. Fixed, so a later rate update
 * moves only the modified date. */
const CREW_RATES_PUBLISHED = "2026-12-03";

export const dynamicParams = false;

export function generateStaticParams() {
  return crewRatePages.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = getCrewRatePage(slug);
  if (!page) {
    return {
      title: "Crew Rate Not Found | Production Engine",
      robots: { index: false, follow: false },
    };
  }
  const canonical = crewRateCanonical(page.slug);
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
      publishedTime: CREW_RATES_PUBLISHED,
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

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

function jsonLdFor(page: CrewRatePage) {
  const canonical = crewRateCanonical(page.slug);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: page.metaTitle,
        description: page.description,
        url: canonical,
        datePublished: CREW_RATES_PUBLISHED,
        dateModified: page.updated,
        isPartOf: { "@type": "CollectionPage", name: "Crew day rates", url: HUB_URL },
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
          { "@type": "ListItem", position: 3, name: "Crew day rates", item: HUB_URL },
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

function EstimatorAside({ page }: { page: CrewRatePage }) {
  return (
    <aside className={local.fits} aria-labelledby="crew-rate-estimator-title">
      <h2 id="crew-rate-estimator-title" className={local.fitsTitle}>
        Price the whole job
      </h2>
      <p className={local.fitsBody}>{page.estimatorPrompt}</p>
      <GrowthLink
        href="/estimator"
        ctaId="crew_rate_estimator"
        eventName="estimator_handoff"
        eventProperties={{ cta_position: "crew_rate_aside" }}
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

function ToolsAside() {
  return (
    <aside className={local.fits} aria-labelledby="crew-rate-tools-title">
      <h2 id="crew-rate-tools-title" className={local.fitsTitle}>
        Run your own numbers
      </h2>
      <ul className={local.faqList}>
        {CREW_RATE_TOOLS.map((tool) => (
          <li key={tool.href}>
            <p className={local.fitsBody}>
              <Link href={tool.href} className={site.inlineLink}>
                {tool.label}
              </Link>
              . {tool.text}
            </p>
          </li>
        ))}
      </ul>
    </aside>
  );
}

export default async function CrewRatePageRoute({ params }: PageProps) {
  const { slug } = await params;
  const page = getCrewRatePage(slug);
  if (!page) notFound();

  const related = page.related
    .map((relatedSlug) => getCrewRatePage(relatedSlug))
    .filter((other): other is CrewRatePage => other !== undefined);

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLdFor(page)) }}
      />
      <SiteNav trialCtaId="crew_rate_nav_trial" />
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
                  <GrowthLink href={CREW_RATES_BASE_PATH} ctaId="breadcrumb_crew_rates" track={false}>
                    Crew day rates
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
                {index === 1 ? <ToolsAside /> : null}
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
              id="more-crew-rates"
              aria-labelledby="more-crew-rates-heading"
              className={`${local.section} ${local.moreWrap}`}
            >
              <h2 id="more-crew-rates-heading" className={site.splitTitle}>
                More crew rates
              </h2>
              <ul className={site.index}>
                {related.map((other) => (
                  <li key={other.slug}>
                    <GrowthLink
                      href={crewRatePath(other.slug)}
                      ctaId="crew_rate_more"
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
                <Link href={CREW_RATES_BASE_PATH} className={site.textLink}>
                  All crew day rates{" "}
                  <span className={site.arrow} aria-hidden>
                    →
                  </span>
                </Link>
              </div>
            </section>
          </div>

          <HandbookCta
            position="end_page"
            trialCtaId="crew_rate_end_trial"
            estimatorCtaId="crew_rate_end_estimator"
            headingId="crew-rate-end-cta"
          />
        </article>
      </main>
      <SiteFooter trialCtaId="crew_rate_footer_trial" />
    </SitePage>
  );
}
