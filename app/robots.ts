import type { MetadataRoute } from "next";
import { MARKETING_INDEXABLE } from "@/lib/seo";

/**
 * Paths that stay out of the crawl regardless of MARKETING_INDEXABLE:
 * authenticated product surfaces, token-gated share links, and internal
 * tooling. None of these carry marketing or legal copy, so there is nothing
 * for a search engine to index even if it ignores this file.
 */
const ALWAYS_DISALLOWED = [
  "/api/",
  "/app/",
  "/platform/",
  "/portal/",
  "/book/",
  "/book-preview/",
  "/budget/",
  "/cinematography-plan/",
  "/crew-profile/",
  "/avail/",
  "/cs/",
  "/d/",
  "/e/",
  // Token share links only. The public /estimator page of sample estimates is
  // indexable (PR #1087), so it is not listed here.
  "/estimate/",
  // app/f/[token]/route.ts streams one project file to whoever holds the
  // token. Same family as /library/ below.
  "/f/",
  "/join/",
  // Token-gated download/share endpoint, same family as /d/, /e/, /sl/,
  // /cs/, /tcs/, /sds/ above; it was missing from this list even though
  // app/library/[token]/route.ts is unscoped-token-gated exactly like them.
  "/library/",
  "/sds/",
  "/set-password/",
  "/sign-in/",
  "/sign-up/",
  // Self-serve signup (owner decision 2026-07-31) lives at /signup, not
  // under the legacy /sign-up/ prefix, so it needs its own entry.
  "/signup",
  "/sl/",
  "/tcs/",
  "/treatment/",
  "/w9/",
  "/brand-toolkit/",
  "/visual-library/admin/",
];

export function buildRobots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // /production-resources is indexed unconditionally (buyer-intent field
      // guides); "/" only joins the allow list once MARKETING_INDEXABLE
      // flips to true in lib/seo.ts, which is the single switch that also
      // drives every marketing/legal page's own <meta name="robots"> tag.
      //
      // /blog/ is allowed unconditionally for a different reason than
      // /production-resources: that is our own page that we want indexed
      // early, this is a customer's page that was never the gate's business.
      // A workspace publishes a post and Disallow: / told Google to skip it.
      // The page-level tag alone would not have been enough either, since a
      // disallowed URL is not crawled far enough to read one.
      allow: MARKETING_INDEXABLE
        ? ["/", "/blog/", "/production-resources/"]
        : ["/blog/", "/production-resources/"],
      // When the marketing site is gated, disallowing "/" already covers
      // every marketing and legal page (/, /pricing, /privacy, /terms,
      // /security, /dpa, /status, /changelog, /request-access, and so on)
      // without listing them one by one, so a new marketing page can never
      // be forgotten here. ALWAYS_DISALLOWED stays in the list either way,
      // since those paths must stay blocked even after the gate opens.
      disallow: MARKETING_INDEXABLE
        ? ALWAYS_DISALLOWED
        : ["/", ...ALWAYS_DISALLOWED],
    },
    sitemap: "https://production-engine.com/sitemap.xml",
    host: "https://production-engine.com",
  };
}

export default buildRobots;
