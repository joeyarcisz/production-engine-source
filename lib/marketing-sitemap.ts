/**
 * The marketing sitemap, kept apart from app/sitemap.ts so that lib/llms-txt.ts
 * and the post-build IndexNow ping can read the same list without importing
 * anything that reaches the database or the logger.
 */
import type { MetadataRoute } from "next";
import { resourcePages, resourceCanonical } from "@/lib/growth-content";
import { featurePages, featureCanonical } from "@/lib/feature-content";
import {
  HANDBOOK_BASE_PATH,
  handbookArticles,
  handbookCanonical,
  handbookLastUpdated,
} from "@/lib/production-handbook";
import {
  TEMPLATES_BASE_PATH,
  productionTemplatePages,
  templateCanonical,
  templatesLastUpdated,
} from "@/lib/production-templates";
import {
  CALCULATORS_BASE_PATH,
  calculatorCanonical,
  calculatorPages,
  calculatorsLastUpdated,
} from "@/lib/production-calculators";
import {
  CREW_RATES_BASE_PATH,
  crewRateCanonical,
  crewRatePages,
  crewRatesLastUpdated,
} from "@/lib/production-crew-rates";
import {
  FILM_INCENTIVES_BASE_PATH,
  incentiveCanonical,
  incentivePages,
  incentivesLastUpdated,
} from "@/lib/production-incentives";
import { developerDocPath, publishedDocPages } from "@/lib/developer-docs/pages";
import { MARKETPLACE_PATH, availableConnections, connectionPath } from "@/lib/marketplace/listings";

import { MARKETPLACE_DOWNLOADS, downloadPagePath } from "@/lib/marketplace/downloads";

const BASE_URL = "https://production-engine.com";
const LAST_MODIFIED = new Date("2026-07-30T00:00:00.000Z");
/** Pages added or rewritten in the 2026-08-16 marketing rebuild. Dated
 * separately so the older entries keep their real last-modified date rather
 * than every URL claiming to have changed at once. */
const REBUILT = new Date("2026-08-16T00:00:00.000Z");
/** The developer documentation at /developers first shipped. */
const DEVELOPERS_PUBLISHED = new Date("2026-09-30T00:00:00.000Z");
/** The marketplace at /marketplace first shipped. */
const MARKETPLACE_PUBLISHED = new Date("2026-10-29T00:00:00.000Z");
/** /estimator became a public page of sample estimates (PR #1087), and the
 * /security, /dpa and /demo entries were added the same day. */
const DECEMBER_2026 = new Date("2026-12-03T00:00:00.000Z");

export function buildSitemap(): MetadataRoute.Sitemap {
  const resourceEntries: MetadataRoute.Sitemap = resourcePages.map((page) => ({
    url: resourceCanonical(page.slug),
    lastModified: LAST_MODIFIED,
    changeFrequency: "monthly",
    priority: 0.75,
  }));

  // The production handbook: a hub and one page per article, each dated by
  // its own last content review.
  const handbookEntries: MetadataRoute.Sitemap = [
    {
      url: `${BASE_URL}${HANDBOOK_BASE_PATH}`,
      lastModified: new Date(`${handbookLastUpdated()}T00:00:00Z`),
      changeFrequency: "monthly",
      priority: 0.75,
    },
    ...handbookArticles.map((article) => ({
      url: handbookCanonical(article.slug),
      lastModified: new Date(`${article.updated}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];

  // The free production templates: a hub and one page per template. The
  // .xlsx downloads are not listed; they are files, not pages, and send
  // X-Robots-Tag: noindex.
  const templateEntries: MetadataRoute.Sitemap = [
    {
      url: `${BASE_URL}${TEMPLATES_BASE_PATH}`,
      lastModified: new Date(`${templatesLastUpdated()}T00:00:00Z`),
      changeFrequency: "monthly",
      priority: 0.75,
    },
    ...productionTemplatePages.map((page) => ({
      url: templateCanonical(page.slug),
      lastModified: new Date(`${page.updated}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];

  // The free crew calculators: a hub and one page per calculator.
  const calculatorEntries: MetadataRoute.Sitemap = [
    {
      url: `${BASE_URL}${CALCULATORS_BASE_PATH}`,
      lastModified: new Date(`${calculatorsLastUpdated()}T00:00:00Z`),
      changeFrequency: "monthly",
      priority: 0.75,
    },
    ...calculatorPages.map((page) => ({
      url: calculatorCanonical(page.slug),
      lastModified: new Date(`${page.updated}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];

  // The crew day rate pages: a hub and one page per position.
  const crewRateEntries: MetadataRoute.Sitemap = [
    {
      url: `${BASE_URL}${CREW_RATES_BASE_PATH}`,
      lastModified: new Date(`${crewRatesLastUpdated()}T00:00:00Z`),
      changeFrequency: "monthly",
      priority: 0.75,
    },
    ...crewRatePages.map((page) => ({
      url: crewRateCanonical(page.slug),
      lastModified: new Date(`${page.updated}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];

  // The state film incentive pages: a hub and one page per state.
  const incentiveEntries: MetadataRoute.Sitemap = [
    {
      url: `${BASE_URL}${FILM_INCENTIVES_BASE_PATH}`,
      lastModified: new Date(`${incentivesLastUpdated()}T00:00:00Z`),
      changeFrequency: "monthly",
      priority: 0.75,
    },
    ...incentivePages.map((page) => ({
      url: incentiveCanonical(page.slug),
      lastModified: new Date(`${page.updated}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];

  // One page per shipped capability. These carry the category and
  // capability keywords, so they rank just under the home page.
  const featureEntries: MetadataRoute.Sitemap = featurePages.map((page) => ({
    url: featureCanonical(page.slug),
    lastModified: REBUILT,
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  // The developer docs, one entry per page in the shared list the sidebar
  // reads. The REST API pages join it only while the API is switched on.
  const developerEntries: MetadataRoute.Sitemap = publishedDocPages().map((page) => ({
    url: `${BASE_URL}${developerDocPath(page.slug)}`,
    lastModified: DEVELOPERS_PUBLISHED,
    changeFrequency: "monthly",
    priority: page.slug ? 0.4 : 0.5,
  }));

  // The marketplace and one page per connection this deployment can offer.
  const marketplaceEntries: MetadataRoute.Sitemap = [
    MARKETPLACE_PATH,
    ...availableConnections().map((listing) => connectionPath(listing.slug)),
  ].map((path) => ({
    url: `${BASE_URL}${path}`,
    lastModified: MARKETPLACE_PUBLISHED,
    changeFrequency: "monthly",
    priority: path === MARKETPLACE_PATH ? 0.7 : 0.5,
  }));

  return [
    {
      url: BASE_URL,
      lastModified: LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${BASE_URL}/pricing`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    // /estimator is a public page of real sample estimates, linked from the
    // homepage, the footer and the resource pages (PR #1087), so it is listed.
    {
      url: `${BASE_URL}/estimator`,
      lastModified: DECEMBER_2026,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/changelog`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 0.5,
    },
    {
      url: `${BASE_URL}/request-access`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${BASE_URL}/terms`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "yearly",
      priority: 0.2,
    },
    {
      url: `${BASE_URL}/connect`,
      lastModified: DECEMBER_2026,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${BASE_URL}/privacy`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "yearly",
      priority: 0.2,
    },
    {
      url: `${BASE_URL}/security`,
      lastModified: DECEMBER_2026,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${BASE_URL}/dpa`,
      lastModified: DECEMBER_2026,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${BASE_URL}/demo`,
      lastModified: DECEMBER_2026,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${BASE_URL}/production-resources`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/features`,
      lastModified: REBUILT,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/compare/studiobinder`,
      lastModified: REBUILT,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    ...featureEntries,
    ...resourceEntries,
    ...handbookEntries,
    ...templateEntries,
    ...calculatorEntries,
    ...crewRateEntries,
    ...incentiveEntries,
    ...developerEntries,
    ...marketplaceEntries,
    ...MARKETPLACE_DOWNLOADS.map((entry) => ({
      url: `${BASE_URL}${downloadPagePath(entry.slug)}`,
      lastModified: new Date("2026-10-30T00:00:00.000Z"),
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
  ];
}
