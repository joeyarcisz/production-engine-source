import { resourceCanonical, resourcePages } from "@/lib/growth-content";
import {
  HANDBOOK_BASE_PATH,
  handbookArticles,
  handbookCanonical,
} from "@/lib/production-handbook";
import {
  TEMPLATES_BASE_PATH,
  productionTemplatePages,
  templateCanonical,
} from "@/lib/production-templates";
import {
  CALCULATORS_BASE_PATH,
  calculatorCanonical,
  calculatorPages,
} from "@/lib/production-calculators";
import {
  CREW_RATES_BASE_PATH,
  crewRateCanonical,
  crewRatePages,
} from "@/lib/production-crew-rates";
import {
  FILM_INCENTIVES_BASE_PATH,
  incentiveCanonical,
  incentivePages,
} from "@/lib/production-incentives";

export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
export const INDEXNOW_ORIGIN = "https://production-engine.com";
export const INDEXNOW_HOST = "production-engine.com";
export const INDEXNOW_KEY = "63d2115bd689d3b08bddbb05c7794f85";
export const INDEXNOW_KEY_LOCATION = `${INDEXNOW_ORIGIN}/${INDEXNOW_KEY}.txt`;
export const INDEXNOW_SITEMAP_URL = `${INDEXNOW_ORIGIN}/sitemap.xml`;
export const INDEXNOW_MAX_URLS = 10_000;

export type IndexNowPayload = {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
};

export function intendedResourceUrls(): string[] {
  return [
    ...resourcePages.map((page) => resourceCanonical(page.slug)),
    `${INDEXNOW_ORIGIN}${HANDBOOK_BASE_PATH}`,
    ...handbookArticles.map((article) => handbookCanonical(article.slug)),
    `${INDEXNOW_ORIGIN}${TEMPLATES_BASE_PATH}`,
    ...productionTemplatePages.map((page) => templateCanonical(page.slug)),
    `${INDEXNOW_ORIGIN}${CALCULATORS_BASE_PATH}`,
    ...calculatorPages.map((page) => calculatorCanonical(page.slug)),
    `${INDEXNOW_ORIGIN}${CREW_RATES_BASE_PATH}`,
    ...crewRatePages.map((page) => crewRateCanonical(page.slug)),
    `${INDEXNOW_ORIGIN}${FILM_INCENTIVES_BASE_PATH}`,
    ...incentivePages.map((page) => incentiveCanonical(page.slug)),
  ];
}

export function extractSitemapUrls(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/giu)]
    .map((match) => match[1].trim().replaceAll("&amp;", "&"));
}

export function validateResourceUrls(urls: string[]): string[] {
  if (urls.length === 0) {
    throw new Error("No buyer-intent resource URLs were selected");
  }
  if (urls.length > INDEXNOW_MAX_URLS) {
    throw new Error(`IndexNow accepts at most ${INDEXNOW_MAX_URLS} URLs per request`);
  }
  if (new Set(urls).size !== urls.length) {
    throw new Error("The buyer-intent resource list contains duplicate URLs");
  }

  for (const value of urls) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`The buyer-intent resource list contains an invalid URL: ${value}`);
    }

    if (url.origin !== INDEXNOW_ORIGIN) {
      throw new Error(`IndexNow URL belongs to an unexpected host: ${value}`);
    }
    if (
      url.username
      || url.password
      || url.search
      || url.hash
      || !url.pathname.startsWith("/production-resources/")
    ) {
      throw new Error(`IndexNow URL is not a canonical buyer-intent resource: ${value}`);
    }
  }

  return [...urls];
}

export function buildIndexNowPayload(urls: string[]): IndexNowPayload {
  return buildIndexNowEnvelope(validateResourceUrls(urls));
}

const PRIVATE_INDEXNOW_PREFIXES = [
  "/api/",
  "/app/",
  "/platform/",
  "/portal/",
] as const;

/**
 * Only the live Vercel deploy pings IndexNow.
 * VERCEL_ENV alone is not enough: a pulled .env and some agent images set
 * that name without being a deploy. VERCEL_URL is set on the build that
 * will be served.
 */
export function shouldPingIndexNowAfterBuild(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return (
    env.VERCEL === "1"
    && env.VERCEL_ENV === "production" // pragma: allowlist secret
    && Boolean(env.VERCEL_URL)
  );
}

export function validateSitemapUrls(urls: string[]): string[] {
  if (urls.length === 0) {
    throw new Error("No sitemap URLs were selected");
  }
  if (urls.length > INDEXNOW_MAX_URLS) {
    throw new Error(`IndexNow accepts at most ${INDEXNOW_MAX_URLS} URLs per request`);
  }
  if (new Set(urls).size !== urls.length) {
    throw new Error("The sitemap URL list contains duplicate URLs");
  }

  for (const value of urls) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`The sitemap URL list contains an invalid URL: ${value}`);
    }

    if (url.origin !== INDEXNOW_ORIGIN) {
      throw new Error(`IndexNow URL belongs to an unexpected host: ${value}`);
    }
    if (url.username || url.password || url.search || url.hash) {
      throw new Error(`IndexNow URL is not a canonical sitemap URL: ${value}`);
    }
    if (
      PRIVATE_INDEXNOW_PREFIXES.some(
        (prefix) => url.pathname === prefix.slice(0, -1) || url.pathname.startsWith(prefix),
      )
    ) {
      throw new Error(`IndexNow URL is a private path: ${value}`);
    }
  }

  return [...urls];
}

export function buildIndexNowSitemapPayload(urls: string[]): IndexNowPayload {
  return buildIndexNowEnvelope(validateSitemapUrls(urls));
}

function buildIndexNowEnvelope(urlList: string[]): IndexNowPayload {
  if (!/^[A-Za-z0-9-]{8,128}$/.test(INDEXNOW_KEY)) {
    throw new Error("The IndexNow key does not match the protocol format");
  }

  return {
    host: INDEXNOW_HOST,
    key: INDEXNOW_KEY,
    keyLocation: INDEXNOW_KEY_LOCATION,
    urlList,
  };
}
