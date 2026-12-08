import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GrowthLink } from "@/components/growth/GrowthLink";
import {
  getRelatedResourcePages,
  getResourcePage,
  resourceCanonical,
  resourcePages,
} from "@/lib/growth-content";
import { defaultShareImages } from "@/lib/seo";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import {
  GuideCrumbs,
  GuideCta,
  GuideList,
  GuideSection,
} from "../resource-components";
import styles from "../resources.module.css";
import { serializeJsonLd } from "@/lib/json-ld";

type PageProps = {
  params: Promise<{ slug: string }> | { slug: string };
};

export function generateStaticParams() {
  return resourcePages.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const resource = getResourcePage(slug);

  if (!resource) {
    return {
      title: "Field Guide Not Found | Production Engine",
      robots: { index: false, follow: false },
    };
  }

  const canonical = resourceCanonical(resource.slug);
  return {
    title: `${resource.metaTitle} | Production Engine`,
    description: resource.description,
    alternates: { canonical },
    robots: { index: true, follow: true },
    openGraph: {
      type: "article",
      url: canonical,
      title: resource.metaTitle,
      description: resource.description,
      siteName: "Production Engine",
      authors: ["Production Engine"],
      images: defaultShareImages(),
    },
    twitter: {
      card: "summary_large_image",
      title: resource.metaTitle,
      description: resource.description,
      images: defaultShareImages(),
    },
  };
}

function jsonLdFor(
  resource: NonNullable<ReturnType<typeof getResourcePage>>
) {
  const canonical = resourceCanonical(resource.slug);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: resource.title,
        description: resource.description,
        url: canonical,
        mainEntityOfPage: canonical,
        dateModified: "2026-07-30",
        author: {
          "@type": "Organization",
          name: "Production Engine",
          url: "https://production-engine.com",
        },
        publisher: {
          "@type": "Organization",
          name: "Production Engine",
          url: "https://production-engine.com",
        },
        about: resource.intent,
        audience: {
          "@type": "Audience",
          audienceType: resource.audience,
        },
        isPartOf: {
          "@type": "CollectionPage",
          name: "Production Operations Field Guides",
          url: "https://production-engine.com/production-resources",
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Production Engine",
            item: "https://production-engine.com",
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Production Operations Field Guides",
            item: "https://production-engine.com/production-resources",
          },
          {
            "@type": "ListItem",
            position: 3,
            name: resource.metaTitle,
            item: canonical,
          },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: resource.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      },
    ],
  };
}

export default async function ProductionResourcePage({ params }: PageProps) {
  const { slug } = await params;
  const resource = getResourcePage(slug);
  if (!resource) notFound();

  const related = getRelatedResourcePages(resource);
  const jsonLd = jsonLdFor(resource);

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(jsonLd),
        }}
      />
      <SiteNav trialCtaId="resource_nav_trial" />
      <main>
        <article>
          <header className={`${site.container} ${site.intro}`}>
            <GuideCrumbs category={resource.category} />
            <h1 className={styles.guideTitle}>{resource.title}</h1>
            <p className={site.lead}>{resource.dek}</p>
            <p className={styles.audience}>
              <strong>Who it&apos;s for:</strong> {resource.audience}
            </p>
            <div className={site.actions}>
              <GrowthLink
                href="/pricing"
                ctaId="resource_hero_trial"
                eventName="trial_signup_handoff"
                eventProperties={{
                  cta_position: "hero",
                  resource_slug: resource.slug,
                  resource_category: resource.category,
                }}
                className={`${site.button} ${site.buttonPrimary}`}
              >
                See plans
              </GrowthLink>
              <GrowthLink
                href="/estimator"
                ctaId="resource_hero_estimator"
                eventName="estimator_handoff"
                eventProperties={{
                  cta_position: "hero",
                  resource_slug: resource.slug,
                  resource_category: resource.category,
                }}
                className={site.textLink}
              >
                Open the estimator{" "}
                <span className={site.arrow} aria-hidden>
                  →
                </span>
              </GrowthLink>
            </div>
          </header>

          <div className={`${site.container} ${site.section}`}>
            <GuideSection
              id="diagnosis"
              title="Find the real problem first"
            >
              <ul className={styles.stack}>
                <li>
                  <h3 className={site.entryTitle}>What you see</h3>
                  <p className={site.entryBody}>{resource.diagnostic.signal}</p>
                </li>
                <li>
                  <h3 className={site.entryTitle}>Why it happens</h3>
                  <p className={site.entryBody}>{resource.diagnostic.cause}</p>
                </li>
                <li>
                  <h3 className={site.entryTitle}>What it costs you</h3>
                  <p className={site.entryBody}>
                    {resource.diagnostic.consequence}
                  </p>
                </li>
              </ul>
            </GuideSection>

            <GuideSection
              id="principles"
              title="Three rules that hold in any tool"
            >
              <ul className={styles.stack}>
                {resource.principles.map((principle) => (
                  <li key={principle.title}>
                    <h3 className={site.entryTitle}>{principle.title}</h3>
                    <p className={site.entryBody}>{principle.body}</p>
                  </li>
                ))}
              </ul>
            </GuideSection>

            <GuideSection
              id="runbook"
              title="Run this on one real job"
              lead="Don't move the whole company at once. Try it on one job you are bidding now, note what doesn't fit, and roll it out once your producers trust it."
            >
              <ol className={styles.steps}>
                {resource.playbook.map((step, index) => (
                  <li key={step.title} className={styles.step}>
                    <span className={styles.stepNumber} aria-hidden>
                      {index + 1}
                    </span>
                    <div>
                      <h3 className={site.entryTitle}>{step.title}</h3>
                      <p className={site.entryBody}>{step.body}</p>
                      <ul className={styles.checks}>
                        {step.checks.map((check) => (
                          <li key={check}>{check}</li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ol>
            </GuideSection>

            <GuideSection
              id="scorecard"
              title="How to tell it's working"
            >
              <ol className={styles.scorecard}>
                {resource.scorecard.map((metric) => (
                  <li key={metric}>{metric}</li>
                ))}
              </ol>
            </GuideSection>

            <GuideSection
              id="fit"
              title="Where Production Engine helps"
              lead="What the product does for this today, and where it stops."
            >
              <div className={styles.fit}>
                <div>
                  <h3 className={styles.fitTitle}>What it does today</h3>
                  <ul className={styles.fitList}>
                    {resource.productFit.current.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <p className={styles.boundary}>
                <strong>Where it stops:</strong>{" "}
                {resource.productFit.boundary}
              </p>
            </GuideSection>

            <GuideSection
              id="questions"
              title="Questions producers ask"
            >
              <ul className={styles.stack}>
                {resource.faqs.map((faq) => (
                  <li key={faq.question}>
                    <h3 className={site.faqQuestion}>{faq.question}</h3>
                    <p className={site.faqAnswer}>{faq.answer}</p>
                  </li>
                ))}
              </ul>
            </GuideSection>

            <GuideSection id="more" title="More field guides">
              <GuideList pages={related} />
            </GuideSection>
          </div>

          <GuideCta
            resource={resource}
            position="end_page"
            title="If this is costing you time or margin, try it on your next job."
          />
        </article>
      </main>
      <SiteFooter trialCtaId="resource_footer_trial" />
    </SitePage>
  );
}
