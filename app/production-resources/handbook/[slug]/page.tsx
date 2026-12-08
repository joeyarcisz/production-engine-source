import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { featurePath } from "@/lib/feature-content";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  HANDBOOK_BASE_PATH,
  getHandbookArticle,
  getRelatedHandbookArticles,
  handbookArticles,
  handbookCanonical,
  type HandbookArticle,
} from "@/lib/production-handbook";
import { templateForHandbookSlug, templatePath } from "@/lib/production-templates";
import { defaultShareImages } from "@/lib/seo";
import styles from "../../resources.module.css";
import {
  HandbookCrumbs,
  HandbookCta,
  HandbookList,
  HandbookSectionView,
  HandbookToc,
  kebab,
  readMinutes,
} from "../handbook-components";
import local from "../handbook.module.css";

type PageProps = {
  params: Promise<{ slug: string }> | { slug: string };
};

const ORIGIN = "https://production-engine.com";
const HUB_URL = `${ORIGIN}${HANDBOOK_BASE_PATH}`;

export function generateStaticParams() {
  return handbookArticles.map((article) => ({ slug: article.slug }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const article = getHandbookArticle(slug);

  if (!article) {
    return {
      title: "Handbook Guide Not Found | Production Engine",
      robots: { index: false, follow: false },
    };
  }

  const canonical = handbookCanonical(article.slug);
  return {
    title: `${article.metaTitle} | Production Engine`,
    description: article.description,
    alternates: { canonical },
    robots: { index: true, follow: true },
    openGraph: {
      type: "article",
      url: canonical,
      title: article.metaTitle,
      description: article.description,
      siteName: "Production Engine",
      publishedTime: article.updated,
      modifiedTime: article.updated,
      images: defaultShareImages(),
    },
    twitter: {
      card: "summary_large_image",
      title: article.metaTitle,
      description: article.description,
      images: defaultShareImages(),
    },
  };
}

function jsonLdFor(article: HandbookArticle) {
  const canonical = handbookCanonical(article.slug);
  const organization = {
    "@type": "Organization",
    name: "Production Engine",
    url: ORIGIN,
  };

  const terms = article.sections.flatMap((section) =>
    section.blocks.flatMap((block) =>
      block.type === "definitions" ? block.items : [],
    ),
  );

  const graph: Record<string, unknown>[] = [
    {
      "@type": "Article",
      headline: article.title,
      description: article.description,
      url: canonical,
      mainEntityOfPage: canonical,
      datePublished: article.updated,
      dateModified: article.updated,
      author: organization,
      publisher: organization,
      articleSection: article.stage,
      isPartOf: {
        "@type": "CollectionPage",
        name: "Production Handbook",
        url: HUB_URL,
      },
      ...(article.sources?.length
        ? {
            citation: article.sources.map((source) => ({
              "@type": "CreativeWork",
              name: source.title,
              url: source.url,
              publisher: { "@type": "Organization", name: source.publisher },
            })),
          }
        : {}),
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Production Engine", item: ORIGIN },
        {
          "@type": "ListItem",
          position: 2,
          name: "Production Operations Field Guides",
          item: `${ORIGIN}/production-resources`,
        },
        { "@type": "ListItem", position: 3, name: "Production Handbook", item: HUB_URL },
        { "@type": "ListItem", position: 4, name: article.metaTitle, item: canonical },
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: article.faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    },
  ];

  if (terms.length > 0) {
    graph.push({
      "@type": "DefinedTermSet",
      name: article.title,
      url: canonical,
      hasDefinedTerm: terms.map((item) => ({
        "@type": "DefinedTerm",
        name: item.term,
        description: item.definition,
        url: `${canonical}#term-${kebab(item.term)}`,
      })),
    });
  }

  return { "@context": "https://schema.org", "@graph": graph };
}

function formatUpdated(updated: string): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${updated}T00:00:00Z`));
}

export default async function HandbookArticlePage({ params }: PageProps) {
  const { slug } = await params;
  const article = getHandbookArticle(slug);
  if (!article) notFound();

  const related = getRelatedHandbookArticles(article);
  const hasQuestions = article.faqs.length > 0;
  const showFit = Boolean(article.productNote && article.featureSlug);
  const template = templateForHandbookSlug(article.slug);
  const sources = article.sources ?? [];

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(jsonLdFor(article)),
        }}
      />
      <SiteNav trialCtaId="handbook_nav_trial" />
      <main>
        <article>
          <header className={`${site.container} ${site.intro}`}>
            <HandbookCrumbs stage={article.stage} />
            <h1 className={styles.guideTitle}>{article.title}</h1>
            <p className={site.lead}>{article.dek}</p>
            <p className={local.meta}>
              {article.stage} · Updated{" "}
              <time dateTime={article.updated}>
                {formatUpdated(article.updated)}
              </time>{" "}
              · {readMinutes(article)} min read
            </p>
            <HandbookToc
              sections={article.sections}
              hasQuestions={hasQuestions}
              hasSources={sources.length > 0}
            />
          </header>

          <div className={`${site.container} ${local.articleBody}`}>
            {template ? (
              <aside
                className={local.fits}
                aria-labelledby="handbook-template-title"
              >
                <h2 id="handbook-template-title" className={local.fitsTitle}>
                  Free template
                </h2>
                <p className={local.fitsBody}>{template.description}</p>
                <GrowthLink
                  href={templatePath(template.slug)}
                  ctaId="handbook_template_link"
                  eventProperties={{
                    cta_position: "template_note",
                    handbook_slug: article.slug,
                  }}
                  className={site.textLink}
                >
                  Get the template{" "}
                  <span className={site.arrow} aria-hidden>
                    →
                  </span>
                </GrowthLink>
              </aside>
            ) : null}

            {article.sections.map((section, index) => (
              <Fragment key={section.id}>
                <HandbookSectionView section={section} />
                {index === 0 && article.estimatorPrompt ? (
                  <aside
                    className={local.fits}
                    aria-labelledby="handbook-estimator-title"
                  >
                    <h2 id="handbook-estimator-title" className={local.fitsTitle}>
                      Price your own job
                    </h2>
                    <p className={local.fitsBody}>{article.estimatorPrompt}</p>
                    <GrowthLink
                      href="/estimator"
                      ctaId="handbook_inline_estimator"
                      eventName="estimator_handoff"
                      eventProperties={{
                        cta_position: "estimator_prompt",
                        handbook_slug: article.slug,
                      }}
                      className={site.textLink}
                    >
                      Open the estimator{" "}
                      <span className={site.arrow} aria-hidden>
                        →
                      </span>
                    </GrowthLink>
                  </aside>
                ) : null}
              </Fragment>
            ))}

            {showFit ? (
              <aside
                className={local.fits}
                aria-labelledby="handbook-fit-title"
              >
                <h2 id="handbook-fit-title" className={local.fitsTitle}>
                  Where Production Engine fits
                </h2>
                <p className={local.fitsBody}>{article.productNote}</p>
                <GrowthLink
                  href={featurePath(article.featureSlug as string)}
                  ctaId="handbook_feature_link"
                  eventProperties={{
                    cta_position: "product_note",
                    handbook_slug: article.slug,
                  }}
                  className={site.textLink}
                >
                  See how it works{" "}
                  <span className={site.arrow} aria-hidden>
                    →
                  </span>
                </GrowthLink>
              </aside>
            ) : null}

            {hasQuestions ? (
              <section
                id="questions"
                aria-labelledby="questions-heading"
                className={`${local.section} ${local.moreWrap}`}
              >
                <h2 id="questions-heading" className={site.splitTitle}>
                  Questions producers ask
                </h2>
                <ul className={local.faqList}>
                  {article.faqs.map((faq) => (
                    <li key={faq.question}>
                      <h3 className={site.faqQuestion}>{faq.question}</h3>
                      <p className={site.faqAnswer}>{faq.answer}</p>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {sources.length > 0 ? (
              <section
                id="sources"
                aria-labelledby="sources-heading"
                className={`${local.section} ${local.moreWrap}`}
              >
                <h2 id="sources-heading" className={site.splitTitle}>
                  Sources
                </h2>
                <ol className={local.sourceList}>
                  {sources.map((source) => (
                    <li key={source.url}>
                      <a href={source.url} className={site.inlineLink}>
                        {source.title}
                      </a>
                      . {source.publisher}. {source.dated}. Last checked{" "}
                      <time dateTime={source.checked}>
                        {formatUpdated(source.checked)}
                      </time>
                      .
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            <section
              id="keep-reading"
              aria-labelledby="keep-reading-heading"
              className={`${local.section} ${local.moreWrap}`}
            >
              <h2 id="keep-reading-heading" className={site.splitTitle}>
                Keep reading
              </h2>
              <div className={local.moreBody}>
                <HandbookList articles={related} />
              </div>
              <div className={local.hubLink}>
                <Link href={HANDBOOK_BASE_PATH} className={site.textLink}>
                  Back to the production handbook{" "}
                  <span className={site.arrow} aria-hidden>
                    →
                  </span>
                </Link>
              </div>
            </section>
          </div>

          <HandbookCta
            position="end_page"
            slug={article.slug}
            trialCtaId="handbook_end_trial"
            estimatorCtaId="handbook_end_estimator"
            headingId="handbook-cta-end-page"
          />
        </article>
      </main>
      <SiteFooter trialCtaId="handbook_footer_trial" />
    </SitePage>
  );
}
