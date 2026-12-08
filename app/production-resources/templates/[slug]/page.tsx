import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { featurePath } from "@/lib/feature-content";
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { serializeJsonLd } from "@/lib/json-ld";
import { getHandbookArticle, handbookPath } from "@/lib/production-handbook";
import {
  TEMPLATES_BASE_PATH,
  getProductionTemplatePage,
  libraryTemplateFor,
  productionTemplatePages,
  templateCanonical,
  templatePath,
  templateDownloadPath,
  type ProductionTemplatePage,
} from "@/lib/production-templates";
import { defaultShareImages } from "@/lib/seo";
import { HandbookCta } from "../../handbook/handbook-components";
import { TemplateWorkbench } from "../template-workbench";
import styles from "../templates.module.css";

type PageProps = {
  params: Promise<{ slug: string }> | { slug: string };
};

const ORIGIN = "https://production-engine.com";
const HUB_URL = `${ORIGIN}${TEMPLATES_BASE_PATH}`;
/** The day the four templates first went live. Fixed, so a later copy review
 * moves only the modified date. */
const TEMPLATES_PUBLISHED = "2026-12-02";

export const dynamicParams = false;

export function generateStaticParams() {
  return productionTemplatePages.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = getProductionTemplatePage(slug);
  if (!page) {
    return {
      title: "Template Not Found | Production Engine",
      robots: { index: false, follow: false },
    };
  }
  const canonical = templateCanonical(page.slug);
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
      publishedTime: TEMPLATES_PUBLISHED,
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

function formatUpdated(updated: string): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${updated}T00:00:00Z`));
}

function jsonLdFor(page: ProductionTemplatePage) {
  const canonical = templateCanonical(page.slug);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: page.metaTitle,
        description: page.description,
        url: canonical,
        dateModified: page.updated,
        isPartOf: { "@type": "CollectionPage", name: "Free production templates", url: HUB_URL },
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
          { "@type": "ListItem", position: 3, name: "Free templates", item: HUB_URL },
          { "@type": "ListItem", position: 4, name: page.sheetName, item: canonical },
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
      {
        "@type": "DigitalDocument",
        name: page.title,
        encodingFormat:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        url: `${canonical}/download`,
        isAccessibleForFree: true,
      },
    ],
  };
}

export default async function ProductionTemplatePageRoute({ params }: PageProps) {
  const { slug } = await params;
  const page = getProductionTemplatePage(slug);
  if (!page) notFound();

  const template = libraryTemplateFor(page);
  const sections = template.sections.filter(
    (section) => section.title !== "Document details",
  );
  const guide = getHandbookArticle(page.handbookSlug);

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLdFor(page)) }}
      />
      <SiteNav trialCtaId="template_nav_trial" />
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
                  <GrowthLink href={TEMPLATES_BASE_PATH} ctaId="breadcrumb_templates" track={false}>
                    Free templates
                  </GrowthLink>
                </li>
                <li>{page.sheetName}</li>
              </ol>
            </nav>
            <h1 className={site.pageTitle}>{page.title}</h1>
            <p className={site.lead}>{page.dek}</p>
            <p className={styles.meta}>
              Updated <time dateTime={page.updated}>{formatUpdated(page.updated)}</time>
            </p>
            <div className={styles.actions}>
              <GrowthLink
                href={templateDownloadPath(slug)}
                download={`${slug}.xlsx`}
                ctaId={`template_xlsx_${slug}`}
                eventProperties={{ cta_position: "template_header", template_slug: slug }}
                className={`${site.button} ${site.buttonPrimary}`}
              >
                Download the Excel file
              </GrowthLink>
              <a href="#fill-in" className={`${site.button} ${site.buttonSecondary}`}>
                Fill it in on this page
              </a>
            </div>
          </header>

          <div className={`${site.container} ${styles.body}`}>
            <section aria-labelledby="on-template" className={styles.section}>
              <h2 id="on-template" className={site.splitTitle}>
                What&apos;s on the template
              </h2>
              <ul className={styles.sectionList}>
                {sections.map((section) => (
                  <li key={section.title}>
                    <h3 className={styles.sectionName}>{section.title}</h3>
                    <ul className={styles.fieldList}>
                      {section.fields.map((field) => (
                        <li key={field.name}>
                          {field.type === "table" && field.columns
                            ? `${field.label}: ${field.columns.map((c) => c.label).join(", ")}`
                            : field.label}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="how-to" className={styles.section}>
              <h2 id="how-to" className={site.splitTitle}>
                How to fill it in
              </h2>
              <ol className={styles.steps}>
                {page.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </section>

            <section id="fill-in" aria-labelledby="fill-in-heading" className={styles.section}>
              <h2 id="fill-in-heading" className={site.splitTitle}>
                Fill it in on this page
              </h2>
              <p className={styles.note}>
                Nothing you type here is sent anywhere or saved. Print or save
                it as a PDF before you leave the page.
              </p>
              <TemplateWorkbench template={template} slug={slug} />
            </section>

            {guide ? (
              <aside className={styles.aside} aria-labelledby="guide-title">
                <h2 id="guide-title" className={styles.asideTitle}>
                  The full guide
                </h2>
                <p className={styles.asideBody}>{guide.description}</p>
                <GrowthLink
                  href={handbookPath(page.handbookSlug)}
                  ctaId="template_guide_link"
                  eventProperties={{ cta_position: "guide_note", template_slug: slug }}
                  className={site.textLink}
                >
                  Read the guide →
                </GrowthLink>
              </aside>
            ) : null}

            <section id="questions" aria-labelledby="questions-heading" className={styles.section}>
              <h2 id="questions-heading" className={site.splitTitle}>
                Questions producers ask
              </h2>
              <ul className={styles.faqList}>
                {page.faqs.map((faq) => (
                  <li key={faq.question}>
                    <h3 className={site.faqQuestion}>{faq.question}</h3>
                    <p className={site.faqAnswer}>{faq.answer}</p>
                  </li>
                ))}
              </ul>
            </section>

            <aside className={styles.aside} aria-labelledby="more-templates-title">
              <h2 id="more-templates-title" className={styles.asideTitle}>
                More free templates
              </h2>
              <ul className={styles.fieldList}>
                {productionTemplatePages
                  .filter((other) => other.slug !== slug)
                  .map((other) => (
                    <li key={other.slug}>
                      <GrowthLink
                        href={templatePath(other.slug)}
                        ctaId="template_sibling_link"
                        eventProperties={{ cta_position: "more_templates", template_slug: slug }}
                        className={site.inlineLink}
                      >
                        {other.sheetName}
                      </GrowthLink>
                    </li>
                  ))}
              </ul>
            </aside>

            <aside className={styles.aside} aria-labelledby="fit-title">
              <h2 id="fit-title" className={styles.asideTitle}>
                Where Production Engine fits
              </h2>
              <p className={styles.asideBody}>{page.productNote}</p>
              <GrowthLink
                href={featurePath(page.featureSlug)}
                ctaId="template_feature_link"
                eventProperties={{ cta_position: "product_note", template_slug: slug }}
                className={site.textLink}
              >
                See how it works →
              </GrowthLink>
            </aside>
          </div>

          <HandbookCta
            position="end_page"
            trialCtaId="template_end_trial"
            estimatorCtaId="template_end_estimator"
            headingId="template-end-cta"
          />
        </article>
      </main>
      <SiteFooter trialCtaId="template_footer_trial" />
    </SitePage>
  );
}
