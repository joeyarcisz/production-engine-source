/**
 * Body of /llms.txt.
 *
 * Entity grounding for people and machines. Not a ranking lever.
 * Built as joined lines so scanner allowlist comments cannot leak into the file.
 */
import { SITE_NAME, SITE_URL } from "@/lib/seo";
import { developerDocPath, publishedDocPages } from "@/lib/developer-docs/pages";
import {
  CALLSHEET_BOUNDARY,
  ENTITY_DESCRIPTION,
  ENTITY_SAME_AS,
  FOUNDER_NAME,
  STUDIO_PARENT_NAME,
  STUDIO_PRODUCTS,
  STUDIOBINDER_BOUNDARY,
} from "@/lib/entity";
import { RESOURCE_BASE_PATH, resourceCanonical, resourcePages } from "@/lib/growth-content";
import { buildSitemap } from "@/lib/marketing-sitemap";
import { featureCanonical, featurePages } from "@/lib/feature-content";
import { HANDBOOK_BASE_PATH, handbookArticles, handbookCanonical } from "@/lib/production-handbook";
import { TEMPLATES_BASE_PATH, productionTemplatePages, templateCanonical } from "@/lib/production-templates";
import { CALCULATORS_BASE_PATH, calculatorCanonical, calculatorPages } from "@/lib/production-calculators";
import { CREW_RATES_BASE_PATH, crewRateCanonical, crewRatePages } from "@/lib/production-crew-rates";
import { FILM_INCENTIVES_BASE_PATH, incentiveCanonical, incentivePages } from "@/lib/production-incentives";
import { MARKETPLACE_PATH, availableConnections, connectionPath } from "@/lib/marketplace/listings";
import { MARKETPLACE_DOWNLOADS, downloadPagePath } from "@/lib/marketplace/downloads";

function absolutePage(path: string): string {
  return path === "/" ? SITE_URL : `${SITE_URL}${path}`;
}

/** Public marketing and legal pages named in /llms.txt. Paths only. */
export const KEY_PUBLIC_PAGES = [
  "/",
  "/features",
  "/pricing",
  "/compare/studiobinder",
  RESOURCE_BASE_PATH,
  "/changelog",
  "/request-access",
  "/connect",
  "/privacy",
  "/terms",
  "/developers",
  "/llms.txt",
] as const;

/** Page titles already carried by the data modules, keyed by absolute URL. */
function titleByUrl(): Map<string, string> {
  const titles = new Map<string, string>();
  for (const page of featurePages) titles.set(featureCanonical(page.slug), page.title);
  for (const page of resourcePages) titles.set(resourceCanonical(page.slug), page.title);
  for (const page of handbookArticles) titles.set(handbookCanonical(page.slug), page.title);
  for (const page of productionTemplatePages) titles.set(templateCanonical(page.slug), page.title);
  for (const page of calculatorPages) titles.set(calculatorCanonical(page.slug), page.title);
  for (const page of crewRatePages) titles.set(crewRateCanonical(page.slug), page.title);
  for (const page of incentivePages) titles.set(incentiveCanonical(page.slug), page.title);
  for (const listing of availableConnections()) {
    titles.set(absolutePage(connectionPath(listing.slug)), listing.name);
  }
  for (const entry of MARKETPLACE_DOWNLOADS) {
    titles.set(absolutePage(downloadPagePath(entry.slug)), entry.name);
  }
  return titles;
}

/** Heading and path prefix for each group of sitemap pages. Order is the print
 * order; the first matching prefix wins, and anything unmatched falls into
 * "Other pages". */
const SITEMAP_GROUPS: ReadonlyArray<{ heading: string; prefix: string }> = [
  { heading: "Features", prefix: "/features/" },
  { heading: "Production handbook", prefix: HANDBOOK_BASE_PATH },
  { heading: "Templates", prefix: TEMPLATES_BASE_PATH },
  { heading: "Calculators", prefix: CALCULATORS_BASE_PATH },
  { heading: "Crew day rates", prefix: CREW_RATES_BASE_PATH },
  { heading: "State film incentives", prefix: FILM_INCENTIVES_BASE_PATH },
  { heading: "Production resources", prefix: `${RESOURCE_BASE_PATH}/` },
  { heading: "Downloads", prefix: `${MARKETPLACE_PATH}/downloads` },
  { heading: "Marketplace", prefix: MARKETPLACE_PATH },
];

/** Every page buildSitemap() returns that "## Pages" and "## Developers" do not
 * already print, grouped by area. Generated from the sitemap so the two cannot
 * drift. Titles come from the page data modules; a page with none prints as a
 * bare URL. Text that /llms.txt keeps free of (see tests) falls back to the
 * bare URL as well. */
function sitemapSections(): string[] {
  const printed = new Set<string>([
    ...KEY_PUBLIC_PAGES.map((path) => absolutePage(path)),
    ...publishedDocPages().map((page) => `${SITE_URL}${developerDocPath(page.slug)}`),
  ]);
  const titles = titleByUrl();
  const groups = new Map<string, string[]>();
  for (const entry of buildSitemap()) {
    if (printed.has(entry.url)) continue;
    printed.add(entry.url);
    const path = new URL(entry.url).pathname;
    const group = SITEMAP_GROUPS.find(
      (candidate) => path === candidate.prefix || path.startsWith(
        candidate.prefix.endsWith("/") ? candidate.prefix : `${candidate.prefix}/`,
      ),
    );
    const heading = group ? group.heading : "Other pages";
    const title = titles.get(entry.url);
    const usable = title && !/\bAI\b|Claude|ChatGPT|OpenAI/i.test(title);
    const line = usable ? `- ${title}: ${entry.url}` : `- ${entry.url}`;
    groups.set(heading, [...(groups.get(heading) ?? []), line]);
  }
  const order = [...SITEMAP_GROUPS.map((group) => group.heading), "Other pages"];
  const out: string[] = [];
  for (const heading of [...new Set(order)]) {
    const rows = groups.get(heading);
    if (!rows) continue;
    out.push(`## ${heading}`, "", ...rows, "");
  }
  return out;
}

export function buildLlmsTxt(): string {
  const products = STUDIO_PRODUCTS.map((product) => {
    const url = product.url ? `: ${product.url}` : "";
    const role = product.role ? ` (${product.role})` : "";
    return `- ${product.name}${url}${role}`;
  });
  const sameAs = ENTITY_SAME_AS.map((url) => `- ${url}`);
  const lines = [
    `# ${SITE_NAME}`,
    "",
    `> ${ENTITY_DESCRIPTION}`,
    "",
    "## Identity",
    "",
    `- Site: ${SITE_URL}`,
    `- Built by: ${FOUNDER_NAME} / ${STUDIO_PARENT_NAME}`,
    `- ${CALLSHEET_BOUNDARY}`,
    "",
    "## Products",
    "",
    ...products,
    "",
    "## Related sites (sameAs)",
    "",
    ...sameAs,
    "",
    "## What this studio is not",
    "",
    `- ${STUDIOBINDER_BOUNDARY}`,
    `- ${CALLSHEET_BOUNDARY}`,
    "",
    "## PE OS (this site)",
    "",
    "- Bid to invoice: estimate on the company rate card, get the client's approval, run the shoot days, log hot costs, match actuals to the budget, bill, collect, close.",
    "- Producer-side call sheets stay on the job, next to its crew, schedule, and costs. Crew rates stay off the sheet. That is not the crew-confirm product.",
    "- Comparison written with StudioBinder's owned ground first: /compare/studiobinder",
    "",
    "## Pages",
    "",
    ...KEY_PUBLIC_PAGES.map((path) => `- ${absolutePage(path)}`),
    "",
    "## Developers",
    "",
    ...publishedDocPages().map((page) => `- ${page.title}: ${SITE_URL}${developerDocPath(page.slug)}`),
    "",
    ...sitemapSections(),
  ];
  return lines.join("\n");
}
