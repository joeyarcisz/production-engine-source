import { z } from "zod";

/**
 * Writing a blog post: the piece PE never had.
 *
 * The donor authors posts as markdown files under content/blog and reads them
 * with gray-matter at request time, which works when the only author owns the
 * repository. PE moved posts into the BlogPost table so each workspace has its
 * own, and that was right, but nothing replaced the front door: no route, no
 * script, and no seed created a row. The manager at /app/blog listed posts,
 * scored their readiness, and offered publish, unpublish, preview and delete
 * over a table that was empty in every tenant and could not stop being empty.
 *
 * These are the pure parts of authoring, kept out of the route so they can be
 * tested without a request or a database.
 */

/** A single authored question and answer. */
export interface BlogFaqPair {
  question: string;
  answer: string;
}

/**
 * URL slug from a title. Lowercase, words joined by hyphens, everything else
 * dropped. Matches the shape the public routes already expect: BlogPost.slug
 * is read straight into /blog/[tenant]/[slug].
 */
export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/**
 * Count the FAQ pairs that are actually answered.
 *
 * A question with no answer is not an FAQ, and counting it would inflate the
 * readiness score for work that has not been done. Donor parity: its
 * countAuthoredFaqs requires both halves too.
 */
export function countAuthoredFaqs(raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  let count = 0;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const question = typeof row.question === "string" ? row.question.trim() : "";
    const answer = typeof row.answer === "string" ? row.answer.trim() : "";
    if (question && answer) count += 1;
  }
  return count;
}

/** Drop unanswered pairs so what is stored is what was counted. */
export function normalizeFaqs(raw: unknown): BlogFaqPair[] {
  if (!Array.isArray(raw)) return [];
  const pairs: BlogFaqPair[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const question = typeof row.question === "string" ? row.question.trim() : "";
    const answer = typeof row.answer === "string" ? row.answer.trim() : "";
    if (question && answer) pairs.push({ question, answer });
  }
  return pairs;
}

/**
 * Count links from this post to another post in the same workspace.
 *
 * The donor counts markdown, `](/blog/slug)`, because that is what its files
 * hold. PE stores rendered HTML, and its public post URLs carry the workspace
 * (/blog/[tenant]/[slug]), so this reads hrefs and requires the tenant
 * segment. A link to the post's own slug does not count: it is not an
 * internal link, it is a link to the page you are on.
 */
export function countInternalBlogLinks(
  contentHtml: string,
  selfSlug?: string,
): number {
  const seen = new Set<string>();
  for (const match of contentHtml.matchAll(
    /href=["']\/blog\/[a-z0-9-]+\/([a-z0-9-]+)(?:[#?][^"']*)?["']/gi,
  )) {
    const slug = match[1]?.toLowerCase();
    if (!slug) continue;
    if (selfSlug && slug === selfSlug.toLowerCase()) continue;
    seen.add(slug);
  }
  return seen.size;
}

/**
 * The derived columns, computed from the content rather than typed by the
 * author. faqCount and internalLinkCount are what the readiness meter reads;
 * both were columns nothing wrote, so every post that could have existed would
 * have scored at most 60% and reported "authored FAQs" and "internal links"
 * missing forever.
 */
export function derivedPostCounts(input: {
  contentHtml: string;
  faqs: unknown;
  slug: string;
}): { faqCount: number; internalLinkCount: number } {
  return {
    faqCount: countAuthoredFaqs(input.faqs),
    internalLinkCount: countInternalBlogLinks(input.contentHtml, input.slug),
  };
}

const faqSchema = z.object({
  question: z.string(),
  answer: z.string(),
});

/**
 * The authored fields of a post. Create requires the core ones; edit takes the
 * same set partial, minus slug. It lives here rather than in the create route
 * so the edit route can reuse it without importing a module whose other export
 * is a request handler.
 */
export const postInputSchema = z.object({
  title: z.string().trim().min(1, "Give the post a title").max(200),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, "Slug can hold lowercase letters, numbers and hyphens")
    .max(80)
    .optional(),
  date: z.string().trim().optional(),
  excerpt: z.string().trim().min(1, "Write a one-line excerpt").max(500),
  category: z.string().trim().min(1, "Pick a category").max(80),
  contentHtml: z.string().min(1, "The post has no body"),
  tags: z.array(z.string().trim().min(1)).max(20).optional(),
  socialImage: z.string().trim().max(500).nullable().optional(),
  interactive: z.string().trim().max(120).nullable().optional(),
  interactiveHeading: z.string().trim().max(200).nullable().optional(),
  interactiveDescription: z.string().trim().max(2000).nullable().optional(),
  faqs: z.array(faqSchema).max(30).optional(),
  distributionLinkedIn: z.string().trim().max(5000).nullable().optional(),
  distributionTwitter: z.array(z.string().trim().min(1)).max(30).optional(),
  distributionInstagram: z.string().trim().max(5000).nullable().optional(),
});
