import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  CALCULATORS_BASE_PATH,
  MEAL_RULE_OPTIONS,
  OVERTIME_PRESETS,
  calculatorCanonical,
  calculatorPages,
  calculatorPath,
  getCalculatorPage,
  type CalculatorPage,
} from "@/lib/production-calculators";
import { defaultShareImages } from "@/lib/seo";
import resources from "../../resources.module.css";
import { HandbookCta, HandbookSectionView } from "../../handbook/handbook-components";
import local from "../../handbook/handbook.module.css";
import { CrewCostCalculator } from "../crew-cost-calculator";
import { MealPenaltyCalculator } from "../meal-penalty-calculator";
import { OvertimeCalculator } from "../overtime-calculator";
import styles from "../calculators.module.css";

type PageProps = {
  params: Promise<{ slug: string }> | { slug: string };
};

const ORIGIN = "https://production-engine.com";
const HUB_URL = `${ORIGIN}${CALCULATORS_BASE_PATH}`;
/** The day the calculators first went live. Fixed, so a later copy review
 * moves only the modified date. */
const CALCULATORS_PUBLISHED = "2026-12-03";

export const dynamicParams = false;

export function generateStaticParams() {
  return calculatorPages.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = getCalculatorPage(slug);
  if (!page) {
    return {
      title: "Calculator Not Found | Production Engine",
      robots: { index: false, follow: false },
    };
  }
  const canonical = calculatorCanonical(page.slug);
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
      publishedTime: CALCULATORS_PUBLISHED,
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

function jsonLdFor(page: CalculatorPage) {
  const canonical = calculatorCanonical(page.slug);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: page.metaTitle,
        description: page.description,
        url: canonical,
        datePublished: CALCULATORS_PUBLISHED,
        dateModified: page.updated,
        isPartOf: { "@type": "CollectionPage", name: "Free crew calculators", url: HUB_URL },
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
          { "@type": "ListItem", position: 3, name: "Free calculators", item: HUB_URL },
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

function CalculatorFor({ page }: { page: CalculatorPage }) {
  switch (page.kind) {
    case "overtime":
      return <OvertimeCalculator presets={OVERTIME_PRESETS} />;
    case "meal":
      return (
        <MealPenaltyCalculator
          rules={MEAL_RULE_OPTIONS}
          overtimeHref={calculatorPath("film-crew-overtime-calculator")}
        />
      );
    case "crew":
      return <CrewCostCalculator />;
  }
}

export default async function CalculatorPageRoute({ params }: PageProps) {
  const { slug } = await params;
  const page = getCalculatorPage(slug);
  if (!page) notFound();

  const others = calculatorPages.filter((other) => other.slug !== page.slug);

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLdFor(page)) }}
      />
      <SiteNav trialCtaId="calculator_nav_trial" />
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
                  <GrowthLink href={CALCULATORS_BASE_PATH} ctaId="breadcrumb_calculators" track={false}>
                    Free calculators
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
            <section id="calculator" aria-labelledby="calculator-heading" className={local.section}>
              <h2 id="calculator-heading" className={site.splitTitle}>
                Work it out
              </h2>
              <p className={styles.privacy}>
                Nothing you type here is sent anywhere or saved. The result is an
                estimate, not payroll.
              </p>
              <CalculatorFor page={page} />
            </section>

            <aside className={local.fits} aria-labelledby="calculator-estimator-title">
              <h2 id="calculator-estimator-title" className={local.fitsTitle}>
                Price the whole job
              </h2>
              <p className={local.fitsBody}>{page.estimatorPrompt}</p>
              <GrowthLink
                href="/estimator"
                ctaId={`calculator_estimator_${page.kind}`}
                eventName="estimator_handoff"
                eventProperties={{ cta_position: "calculator_aside" }}
                className={site.textLink}
              >
                Open the estimator{" "}
                <span className={site.arrow} aria-hidden>
                  →
                </span>
              </GrowthLink>
            </aside>

            <div className={styles.sections}>
              {page.sections.map((section) => (
                <HandbookSectionView key={section.id} section={section} />
              ))}
            </div>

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
              id="more-calculators"
              aria-labelledby="more-calculators-heading"
              className={`${local.section} ${local.moreWrap}`}
            >
              <h2 id="more-calculators-heading" className={site.splitTitle}>
                More calculators
              </h2>
              <ul className={`${site.index} ${styles.moreList}`}>
                {others.map((other) => (
                  <li key={other.slug}>
                    <GrowthLink
                      href={calculatorPath(other.slug)}
                      ctaId={`calculator_more_${other.kind}`}
                      track={false}
                      className={site.indexLink}
                    >
                      <span className={site.indexTitle}>{other.title}</span>
                      <span className={site.indexDek}>{other.description}</span>
                      <span className={site.indexArrow} aria-hidden>
                        →
                      </span>
                    </GrowthLink>
                  </li>
                ))}
              </ul>
              <div className={local.hubLink}>
                <Link href={CALCULATORS_BASE_PATH} className={site.textLink}>
                  All free calculators{" "}
                  <span className={site.arrow} aria-hidden>
                    →
                  </span>
                </Link>
              </div>
            </section>
          </div>

          <HandbookCta
            position="end_page"
            trialCtaId="calculator_end_trial"
            estimatorCtaId="calculator_end_estimator"
            headingId="calculator-end-cta"
          />
        </article>
      </main>
      <SiteFooter trialCtaId="calculator_footer_trial" />
    </SitePage>
  );
}
