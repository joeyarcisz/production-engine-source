import type { Metadata } from "next";

/**
 * Single source of truth for Production Engine's public-page SEO metadata.
 *
 * MARKETING_INDEXABLE governs BOTH app/robots.ts (crawl-time robots.txt) and
 * every marketing/legal page's <meta name="robots"> tag via marketingRobots()
 * below, so the two can never fall out of sync again. Before this file,
 * app/robots.ts allowed "/" while app/layout.tsx (and several pages)
 * hardcoded { index: false, follow: false } independently.
 *
 * The owner gated marketing and legal pages out of search on 2026-07-31 and
 * opened them on 2026-08-13. TO RE-GATE: flip MARKETING_INDEXABLE to `false`
 * below and redeploy. Every page built with buildPageMetadata() and
 * app/robots.ts both read this one constant, so they move together.
 *
 * Two pages are deliberately NOT wired to this switch and pass their own
 * `robots` value to buildPageMetadata() instead:
 *   - /production-resources: indexed unconditionally today (buyer-intent
 *     field guides), independent of marketing launch timing.
 *   - /estimator: stays noindex unconditionally, even after this flips
 *     ("unlisted beta ... shared by hand", per its own page.tsx comment).
 */
export const MARKETING_INDEXABLE = true;

export const SITE_URL = "https://production-engine.com";
export const SITE_NAME = "Production Engine";
/** The static app/opengraph-image.png, served at /opengraph-image.png and
 * reused across secondary pages that don't need a bespoke card. This path
 * must name a file that exists: a missing one 404s and link previews show
 * no image. The file is the PE brand mark at 1200x630, not the retired
 * cinema-camera cutaway. */
export const DEFAULT_OG_IMAGE = `${SITE_URL}/opengraph-image.png`;
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_ALT = "PE brand mark";

type ShareImage = { url: string; width?: number; height?: number; alt?: string };

/** Open Graph / Twitter image objects so pages that set their own card
 * still advertise the 1200x630 PE mark instead of a bare URL. A custom
 * `url` is passed through bare: a blog post's social image is whatever the
 * author linked, so the page must not claim its size or the PE alt. */
export function defaultShareImages(url: string = DEFAULT_OG_IMAGE): ShareImage[] {
  if (url !== DEFAULT_OG_IMAGE) return [{ url }];
  return [{ url, width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: OG_IMAGE_ALT }];
}

/** Metadata["robots"] also accepts a plain string; every caller in this
 * codebase uses the object form, so this type narrows to just that shape
 * (callers that need `.index`/`.follow` don't have to deal with the string
 * variant). */
export type RobotsDirective = { index: boolean; follow: boolean };

export function marketingRobots(): RobotsDirective {
  return MARKETING_INDEXABLE
    ? { index: true, follow: true }
    : { index: false, follow: false };
}

/**
 * Robots for a page whose content belongs to a customer, not to us.
 *
 * MARKETING_INDEXABLE is the owner's decision about when Production Engine's
 * own marketing and legal pages enter search results. A workspace's blog is
 * neither. A customer who writes a post and presses publish has made the only
 * decision that matters for that page, and holding it out of the index until
 * PE is ready to launch takes the value of publishing away from the person
 * paying for it. Reached through `/blog/<workspace>`, served under the
 * workspace's own name and logo.
 *
 * Not the same as `/production-resources`, which opts out of the gate because
 * it is buyer-intent content of ours that we want indexed early. This opts out
 * because the gate was never about this content.
 */
export function tenantContentRobots(): RobotsDirective {
  return { index: true, follow: true };
}

export interface PageMetadataInput {
  title: string;
  description: string;
  /** Site-relative path, e.g. "/privacy". Used for the canonical URL and
   * the Open Graph url. */
  path: string;
  /** Defaults to marketingRobots(). Pass an explicit value to opt a page
   * out of the shared switch (see MARKETING_INDEXABLE doc above). */
  robots?: RobotsDirective;
  ogImage?: string;
  /**
   * Present when the page is one article rather than a section of the site.
   * Switches the Open Graph type, which is what makes a shared link render as
   * a story with a date instead of a site card.
   */
  article?: {
    /** ISO 8601. A plain YYYY-MM-DD day is accepted and read as UTC. */
    publishedTime: string;
  };
  /**
   * Defaults to "Production Engine". A workspace blog passes the workspace's
   * company name, because the reader came from that customer's newsletter to
   * read that customer's writing and the platform is not the publisher. The
   * page already carries their logo and name; the share card should agree.
   */
  siteName?: string;
}

/**
 * Builds a complete, self-contained Metadata object: title, description,
 * canonical, robots, and Open Graph + Twitter card, all explicit on the
 * page rather than inherited from a parent layout. Before this helper,
 * /changelog, /pricing, and /request-access defined their own title but no
 * openGraph block, so sharing a link to any of them rendered the ROOT
 * layout's Open Graph card (homepage title, homepage url) instead of their
 * own: this is what a shared link "not previewing correctly" looks like in
 * practice, independent of the noindex/indexed question.
 */
export function buildPageMetadata({
  title,
  description,
  path,
  robots,
  ogImage = DEFAULT_OG_IMAGE,
  article,
  siteName = SITE_NAME,
}: PageMetadataInput): Metadata {
  const url = `${SITE_URL}${path}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: robots ?? marketingRobots(),
    openGraph: {
      ...(article
        ? { type: "article" as const, publishedTime: article.publishedTime }
        : { type: "website" as const }),
      url,
      siteName,
      title,
      description,
      images: defaultShareImages(ogImage),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: defaultShareImages(ogImage),
    },
  };
}
