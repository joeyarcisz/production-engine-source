import type { Metadata } from "next";
import Link from "next/link";
import { resourcePages, type ResourceCategory } from "@/lib/growth-content";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { CATEGORY_LABEL, GuideCta, GuideList, GuideSection } from "./resource-components";
import { defaultShareImages } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { CREW_RATES_BASE_PATH, crewRatePages } from "@/lib/production-crew-rates";
import { FILM_INCENTIVES_BASE_PATH, states as incentiveStates } from "@/lib/production-incentives";

const canonical = "https://production-engine.com/production-resources";
const ogTitle = "Production Operations Field Guides";
const ogDescription =
  "Plain guides for the people who bid, approve, and budget commercial production work.";

export const metadata: Metadata = {
  title: "Production Operations Field Guides | Production Engine",
  description:
    "Practical field guides for commercial production estimating, rate cards, client approvals, budget handoff, margin control, and software decisions.",
  alternates: { canonical },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    url: canonical,
    title: ogTitle,
    description: ogDescription,
    siteName: "Production Engine",
    images: defaultShareImages(),
  },
  twitter: {
    card: "summary_large_image",
    title: ogTitle,
    description: ogDescription,
    images: defaultShareImages(),
  },
};

const CATEGORY_ORDER: ResourceCategory[] = [
  "Use case",
  "Alternatives",
  "Workflow failure",
];

const CATEGORY_COPY: Record<ResourceCategory, string> = {
  "Use case":
    "Bidding, rate cards, client approval, and turning an awarded bid into a budget.",
  Alternatives:
    "Compare tools by the work they take off your plate, not by the length of the feature list.",
  "Workflow failure":
    "Where jobs lose money or track, and how to fix it before adding another tool.",
};

export default function ProductionResourcesPage() {
  const grouped = CATEGORY_ORDER.map((category) => ({
    category,
    pages: resourcePages.filter((page) => page.category === category),
  }));

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Production Operations Field Guides",
    description: metadata.description,
    url: canonical,
    isPartOf: {
      "@type": "WebSite",
      name: "Production Engine",
      url: "https://production-engine.com",
    },
    hasPart: resourcePages.map((page) => ({
      "@type": "Article",
      headline: page.title,
      url: `https://production-engine.com/production-resources/${page.slug}`,
      about: page.intent,
    })),
  };

  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(collectionSchema),
        }}
      />
      <SiteNav trialCtaId="resources_nav_trial" />
      <main>
        <header className={`${site.container} ${site.intro}`}>
          <p className={site.kicker}>{resourcePages.length} field guides</p>
          <h1 className={site.pageTitle}>
            Guides for the business side of production.
          </h1>
          <p className={site.lead}>
            For the people who bid jobs, get them approved, and keep them on
            budget. Each guide ends with steps to try on one real job and a
            plain account of what Production Engine does and doesn&apos;t
            do.
          </p>
          <p className={site.leadNote}>
            No made-up customers, results, or competitor claims. Where a
            guide describes the product, it says only what Production Engine
            does today.
          </p>
        </header>

        <div className={`${site.container} ${site.section}`}>
          {grouped.map(({ category, pages }) => (
            <GuideSection
              key={category}
              id={`guides-${category.toLowerCase().replace(/\s+/g, "-")}`}
              title={CATEGORY_LABEL[category]}
              lead={CATEGORY_COPY[category]}
            >
              <GuideList pages={pages} />
            </GuideSection>
          ))}

          <GuideSection
            id="handbook"
            title="The production handbook"
            lead="Craft guides for prep, the shoot and delivery: call sheets, insurance certificates, crew roles, Ad-ID and more."
          >
            <Link href="/production-resources/handbook" className={site.textLink}>
              Open the handbook{" "}
              <span className={site.arrow} aria-hidden>
                →
              </span>
            </Link>
          </GuideSection>

          <GuideSection
            id="templates"
            title="Free production templates"
            lead="A call sheet, a creative brief, a change order and a certificate of insurance request. Download each as an Excel file or fill it in and save it as a PDF, with no sign-up."
          >
            <Link href="/production-resources/templates" className={site.textLink}>
              Get the templates{" "}
              <span className={site.arrow} aria-hidden>
                →
              </span>
            </Link>
          </GuideSection>

          <GuideSection
            id="calculators"
            title="Free crew calculators"
            lead="Work out a day with overtime, the meal penalties on a long shoot and the cost of a crew. Enter your own rates; the rules come from official sources, linked on each page."
          >
            <Link href="/production-resources/calculators" className={site.textLink}>
              Open the calculators{" "}
              <span className={site.arrow} aria-hidden>
                →
              </span>
            </Link>
          </GuideSection>

          <GuideSection
            id="crew-rates"
            title="Crew day rates"
            lead={`Union scale for ${crewRatePages.length} commercial crew positions, from the IATSE commercial wage chart, with what a 10-hour day pays.`}
          >
            <Link href={CREW_RATES_BASE_PATH} className={site.textLink}>
              Open the crew rates{" "}
              <span className={site.arrow} aria-hidden>
                →
              </span>
            </Link>
          </GuideSection>

          <GuideSection
            id="film-incentives"
            title="State film incentives for commercials"
            lead={`Whether ${incentiveStates.length} states' film incentives cover a commercial, and on what terms: the minimum, the rate and the caps, quoted from each state's own pages.`}
          >
            <Link href={FILM_INCENTIVES_BASE_PATH} className={site.textLink}>
              Open the state incentives{" "}
              <span className={site.arrow} aria-hidden>
                →
              </span>
            </Link>
          </GuideSection>
        </div>

        <GuideCta
          position="hub"
          title="Read a guide, then try it on your next job."
        />
      </main>
      <SiteFooter trialCtaId="resources_footer_trial" />
    </SitePage>
  );
}
