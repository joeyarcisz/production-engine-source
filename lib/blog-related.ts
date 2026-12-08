import type { PublicBlogPostMeta } from "@/lib/blog";

/**
 * Ranking the posts to read next.
 *
 * A reader who finishes a post has nowhere to go. The post page ends at the
 * tag list, and the only way back into the workspace's writing is the nav link
 * to the index. Every post is a dead end, which is the one thing a blog is not
 * supposed to be.
 *
 * Scoring is the donor's: same category, shared tags, a small bump for recent
 * posts, then newest-first as the fallback so a post is never left with an
 * empty module. Two deliberate changes:
 *
 *   1. `now` is an argument. The donor reads Date.now() inside the loop and
 *      then documents itself as deterministic for a given catalog, which it is
 *      not: the recency bump moves as the clock does. Passing it in makes the
 *      claim true and the function testable without freezing time.
 *   2. Dates parse as UTC. PE stores `date` as YYYY-MM-DD and formats it with
 *      an explicit Z everywhere else; the donor appends a bare "T00:00:00",
 *      which a machine west of Greenwich reads as the previous day.
 */

export interface RelatedPostScore {
  post: PublicBlogPostMeta;
  score: number;
  /** Why this post ranked. Shown to nobody; useful when a ranking looks wrong. */
  reasons: string[];
}

/** The post being read. Only the fields ranking needs. */
export type RelatedPostSubject = Pick<
  PublicBlogPostMeta,
  "slug" | "category" | "tags" | "date"
>;

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase();
}

function parseDate(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getTime();
}

const RECENT_DAYS = 60;
const DAY_MS = 1000 * 60 * 60 * 24;

export function rankRelatedPosts(
  current: RelatedPostSubject,
  catalog: PublicBlogPostMeta[],
  limit = 3,
  now: number = Date.now(),
): RelatedPostScore[] {
  const currentTags = new Set(current.tags.map(normalizeTag).filter(Boolean));
  const currentCategory = current.category.trim().toLowerCase();

  const ranked: RelatedPostScore[] = [];

  for (const post of catalog) {
    if (post.slug === current.slug) continue;

    let score = 0;
    const reasons: string[] = [];

    if (post.category.trim().toLowerCase() === currentCategory) {
      score += 5;
      reasons.push("same category");
    }

    let shared = 0;
    for (const tag of post.tags) {
      if (currentTags.has(normalizeTag(tag))) shared += 1;
    }
    if (shared > 0) {
      score += shared * 3;
      reasons.push(`${shared} shared tag${shared === 1 ? "" : "s"}`);
    }

    const ageDays = Math.max(0, (now - parseDate(post.date)) / DAY_MS);
    if (ageDays < RECENT_DAYS) {
      score += 1;
      reasons.push("recent");
    }

    if (score <= 0) continue;
    ranked.push({ post, score, reasons });
  }

  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      parseDate(b.post.date) - parseDate(a.post.date) ||
      a.post.slug.localeCompare(b.post.slug),
  );

  // Thin topical overlap is the normal case for a workspace with four posts.
  // Fill with the newest of the rest so the module is never empty on a blog
  // that does have somewhere to send the reader.
  if (ranked.length < limit) {
    const have = new Set(ranked.map((entry) => entry.post.slug));
    const fillers = catalog
      .filter((post) => post.slug !== current.slug && !have.has(post.slug))
      .sort(
        (a, b) =>
          parseDate(b.date) - parseDate(a.date) || a.slug.localeCompare(b.slug),
      );
    for (const post of fillers) {
      if (ranked.length >= limit) break;
      ranked.push({ post, score: 0, reasons: ["newest remaining"] });
    }
  }

  return ranked.slice(0, limit);
}

export function getRelatedPosts(
  current: RelatedPostSubject,
  catalog: PublicBlogPostMeta[],
  limit = 3,
  now?: number,
): PublicBlogPostMeta[] {
  return rankRelatedPosts(current, catalog, limit, now).map(
    (entry) => entry.post,
  );
}
