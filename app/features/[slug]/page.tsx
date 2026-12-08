/**
 * /features/[slug]: one page per shipped capability.
 *
 * Content lives in lib/feature-content.ts. The page shape is deliberately
 * uniform: the problem, what it does, how it compares, questions, related
 * capabilities. A consistent shape is easier for a buyer to scan across
 * pages and gives the FAQ schema a predictable place to attach.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import site from "@/components/marketing/site.module.css";
import {
  featureCanonical,
  featurePages,
  featurePath,
  getFeaturePage,
  getRelatedFeaturePages,
} from "@/lib/feature-content";
import { defaultShareImages } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { breadcrumbJsonLd, faqJsonLd } from "@/lib/structured-data";
import {
  ComparisonTable,
  EntryList,
  FaqList,
  FeatureCta,
  FeatureShell,
  PageIntro,
  Section,
} from "../feature-components";

type PageProps = {
  params: Promise<{ slug: string }> | { slug: string };
};

export function generateStaticParams() {
  return featurePages.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const feature = getFeaturePage(slug);

  if (!feature) {
    return {
      title: "Feature Not Found | Production Engine",
      robots: { index: false, follow: false },
    };
  }

  const canonical = featureCanonical(feature.slug);
  return {
    title: feature.metaTitle,
    description: feature.description,
    alternates: { canonical },
    robots: { index: true, follow: true },
    openGraph: {
      type: "website",
      url: canonical,
      title: feature.metaTitle,
      description: feature.description,
      siteName: "Production Engine",
      images: defaultShareImages(),
    },
    twitter: {
      card: "summary_large_image",
      title: feature.metaTitle,
      description: feature.description,
      images: defaultShareImages(),
    },
  };
}

export default async function FeatureDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const feature = getFeaturePage(slug);
  if (!feature) notFound();

  const related = getRelatedFeaturePages(feature);

  return (
    <FeatureShell current="features">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            faqJsonLd(
              feature.faqs.map((f) => ({ q: f.question, a: f.answer })),
            ),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Features", path: "/features" },
              { name: feature.title, path: featurePath(feature.slug) },
            ]),
          ),
        }}
      />

      <PageIntro
        crumbs={[{ label: "Features", href: "/features" }, { label: feature.stage }]}
        title={feature.title}
      >
        <p className={site.lead}>{feature.dek}</p>
      </PageIntro>

      <section className={`${site.container} ${site.section}`} aria-labelledby="problem-title">
        <h2 id="problem-title" className={site.sectionLabel}>
          The problem
        </h2>
        <p className={site.statement}>{feature.problem}</p>
      </section>

      <Section id="capabilities-title" title="How it works">
        <EntryList items={feature.capabilities} />
      </Section>

      <Section
        id="comparison-title"
        title="The difference is what happens after the plan"
      >
        <ComparisonTable rows={feature.comparison} />
        <p className={site.note}>
          &ldquo;Planning-only production tools&rdquo; describes the common
          shape of scheduling, call-sheet, and breakdown products, not one
          named competitor. For a direct comparison, see{" "}
          <Link href="/compare/studiobinder" className={site.inlineLink}>
            Production Engine vs StudioBinder
          </Link>
          .
        </p>
      </Section>

      <Section id="questions-title" title="Questions producers ask">
        <FaqList faqs={feature.faqs} />
      </Section>

      {related.length > 0 && (
        <section className={`${site.container} ${site.section}`} aria-labelledby="related-title">
          <div className={site.split}>
            <div>
              <h2 id="related-title" className={site.splitTitle}>
                Works with
              </h2>
              <p className={site.splitBody}>
                These work on the same job.
              </p>
            </div>
            <ul className={site.index}>
              {related.map((page) => (
                <li key={page.slug}>
                  <Link href={featurePath(page.slug)} className={site.indexLink}>
                    <span className={site.indexTitle}>{page.navLabel}</span>
                    <span className={site.indexDek}>{page.title}</span>
                    <span className={site.indexArrow} aria-hidden>
                      →
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <FeatureCta ctaId={`feature_${feature.slug.replace(/-/g, "_")}`} />
    </FeatureShell>
  );
}
