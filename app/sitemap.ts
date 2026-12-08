import type { MetadataRoute } from "next";
import { buildSitemap as buildMarketingSitemap } from "@/lib/marketing-sitemap";
import { buildTenantContentSitemap } from "@/lib/public-sitemap";
import { logError } from "@/lib/logger";

/** The marketing list lives in lib/marketing-sitemap.ts so it can be read
 * without the database. Kept here as a thin function so existing importers
 * and tests/platform/public-sitemap.test.ts (which reads this file's source)
 * keep working. */
export function buildSitemap(): MetadataRoute.Sitemap {
  return buildMarketingSitemap();
}

/**
 * The marketing pages, plus whatever workspaces have published.
 *
 * robots.txt has allowed `/blog/` unconditionally since that surface existed,
 * and this file never mentioned it, so a workspace's blog could be crawlable
 * and unannounced.
 *
 * Revalidated hourly rather than built once. A sitemap frozen at deploy time
 * would announce whatever a workspace had published the last time PE shipped,
 * which for a customer publishing their own pages is the wrong clock entirely.
 * A workspace's own content failing to load must not take the marketing sitemap
 * down with it, so that half is served either way.
 */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const marketing = buildSitemap();
  try {
    return [...marketing, ...(await buildTenantContentSitemap())];
  } catch (error) {
    logError({ route: "sitemap.xml", step: "tenant-content" }, error);
    return marketing;
  }
}
