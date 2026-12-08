import type { Metadata } from "next";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  HANDBOOK_STAGES,
  handbookArticles,
  handbookCanonical,
  type HandbookStage,
} from "@/lib/production-handbook";
import { defaultShareImages } from "@/lib/seo";
import { GuideSection } from "../resource-components";
import {
  HandbookCrumbs,
  HandbookCta,
  HandbookList,
  kebab,
} from "./handbook-components";

const canonical = "https://production-engine.com/production-resources/handbook";
const title = "Production Handbook";
const description =
  "Free, plain guides to commercial production paperwork and process: briefs, usage rights, prep timelines, crew roles, COIs, call sheets and delivery.";

export const metadata: Metadata = {
  title: "Production Handbook | Production Engine",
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

const STAGE_LEAD: Record<HandbookStage, string> = {
  "Before the bid":
    "Get the scope and the rights straight before anyone prices the job.",
  Prep: "Timelines, crew and the paperwork a location will ask for.",
  "Shoot day": "The document that runs the day.",
  "Post and delivery":
    "Revisions, change orders and getting the spot accepted.",
  Reference: "The words you hear on set and in a bid.",
};

export default function ProductionHandbookPage() {
  const stages = HANDBOOK_STAGES.map((stage) => ({
    stage,
    articles: handbookArticles.filter((article) => article.stage === stage),
  })).filter(({ articles }) => articles.length > 0);

  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: title,
        description,
        url: canonical,
        isPartOf: {
          "@type": "WebSite",
          name: "Production Engine",
          url: "https://production-engine.com",
        },
        hasPart: handbookArticles.map((article) => ({
          "@type": "Article",
          headline: article.title,
          url: handbookCanonical(article.slug),
          dateModified: article.updated,
        })),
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
            name: title,
            item: canonical,
          },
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
      <SiteNav trialCtaId="handbook_hub_nav_trial" />
      <main>
        <header className={`${site.container} ${site.intro}`}>
          <HandbookCrumbs />
          <p className={site.kicker}>{handbookArticles.length} guides</p>
          <h1 className={site.pageTitle}>The production handbook.</h1>
          <p className={site.lead}>
            Plain, free guides to the paperwork and process of commercial
            production, from the first brief to the final delivery file.
          </p>
          <p className={site.leadNote}>
            General guidance, not legal or insurance advice. Where a rule
            changes by contract, state or union, the guide says so.
          </p>
        </header>

        <div className={`${site.container} ${site.section}`}>
          {stages.map(({ stage, articles }) => (
            <GuideSection
              key={stage}
              id={`stage-${kebab(stage)}`}
              title={stage}
              lead={STAGE_LEAD[stage]}
            >
              <HandbookList articles={articles} />
            </GuideSection>
          ))}
        </div>

        <HandbookCta
          position="hub"
          trialCtaId="handbook_hub_trial"
          estimatorCtaId="handbook_hub_estimator"
          headingId="handbook-cta-hub"
        />
      </main>
      <SiteFooter trialCtaId="handbook_hub_footer_trial" />
    </SitePage>
  );
}
