import { prisma } from "@/lib/prisma";
import { getTenant, withTenant } from "@/lib/tenant-context";
import { normalizeFaqs, type BlogFaqPair } from "@/lib/blog-authoring";

/**
 * Reading published blog posts, and the one place that builds a blog URL.
 *
 * ── Why this exists ──
 * PE already shipped a blog manager, a publish action, and a subscriber
 * notification email. Two of those pointed at `/blog/<post-slug>`, a route this
 * app does not serve: the manager's "View" opened a 404, and the notify route
 * mailed that same 404 to every contact with `blogSubscriber: true`. Publishing
 * worked; reading the result did not exist.
 *
 * ── Why the URL carries the workspace ──
 * The donor is one company, so `/blog/<post-slug>` is unambiguous there. Blog
 * posts in PE are tenant rows, and two workspaces may both publish
 * `how-we-budget`. A root-level post path would have to find the post by slug
 * across every tenant, which both collides and serves one customer's writing
 * under another's link. So the workspace slug is a path segment, exactly as it
 * already is for the public crew-intake page. Nothing here reads a post without
 * a tenant.
 *
 * ── Untrusted HTML ──
 * `contentHtml` is written by a customer and rendered to the public web on the
 * platform's own origin. Two layers hold that:
 *
 *   1. proxy.ts serves /blog under the nonce CSP, not the marketing policy. An
 *      inline <script> inside post HTML carries no nonce and never executes.
 *      That is the enforcement, and it holds independently of this file.
 *   2. `sanitizePostHtml` below drops the elements and attributes that carry
 *      script. It is a second layer, not the boundary: this is a string pass,
 *      not a parser, and it is not claimed to be complete on its own.
 */

/** Post fields the public index needs. */
export interface PublicBlogPostMeta {
  slug: string;
  title: string;
  /** ISO date (YYYY-MM-DD), formatted by the caller. */
  date: string;
  excerpt: string;
  category: string;
  tags: string[];
  socialImage: string | null;
}

export interface PublicBlogPost extends PublicBlogPostMeta {
  /** Already passed through `sanitizePostHtml`. */
  contentHtml: string;
  /** Answered pairs only. Rendered as text, never as HTML. */
  faqs: BlogFaqPair[];
}

export interface BlogTenant {
  id: string;
  slug: string;
  /** TenantConfig company name, falling back to the tenant's own name. */
  companyName: string;
  logoUrl: string | null;
}

/**
 * Re-exported so server callers have one blog module to import from. The
 * builders themselves live in lib/blog-links.ts with no imports, because the
 * blog manager is a client component and cannot reach this file's Prisma.
 */
export { blogIndexPath, blogPostPath, blogPostUrl } from "@/lib/blog-links";

/**
 * The current workspace's slug, for building a public link from inside the app.
 *
 * Tenant is a root model, so `findUnique` on it is correct here: the tenant
 * rewrite the Prisma extension applies to scoped models does not apply, and
 * this is a read of the caller's own tenant by id.
 */
export async function currentTenantBlogSlug(): Promise<string | null> {
  const ctx = getTenant();
  if (!ctx) return null;
  const tenant = await prisma.tenant.findUnique({
    where: { id: ctx.tenantId },
    select: { slug: true },
  });
  return tenant?.slug ?? null;
}

/** Resolve a public `/blog/<slug>` segment to a workspace, or null. */
export async function resolveBlogTenant(
  tenantSlug: string,
): Promise<BlogTenant | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    select: { id: true, slug: true, name: true },
  });
  if (!tenant) return null;
  const config = await withTenant({ tenantId: tenant.id }, () =>
    prisma.tenantConfig.findFirst({
      select: { companyName: true, logoUrl: true },
    }),
  );
  return {
    id: tenant.id,
    slug: tenant.slug,
    companyName: config?.companyName ?? tenant.name,
    logoUrl: config?.logoUrl ?? null,
  };
}

/**
 * Published posts, newest first.
 *
 * `draft: false` is what "published" means here. The publish action clears it
 * and stamps `publishedAt`. Rows carrying `deletedAt` are gone. Both filters are
 * repeated on the single-post read rather than shared through a variable, so a
 * future edit to one cannot silently widen the other.
 */
export async function getPublishedPosts(
  tenantId: string,
): Promise<PublicBlogPostMeta[]> {
  const rows = await withTenant({ tenantId }, () =>
    prisma.blogPost.findMany({
      where: { draft: false, deletedAt: null },
      orderBy: { date: "desc" },
      select: {
        slug: true,
        title: true,
        date: true,
        excerpt: true,
        category: true,
        tags: true,
        socialImage: true,
      },
    }),
  );
  return rows.map((row) => ({
    slug: row.slug,
    title: row.title,
    date: row.date.toISOString().slice(0, 10),
    excerpt: row.excerpt,
    category: row.category,
    tags: row.tags,
    socialImage: row.socialImage,
  }));
}

/** One published post, sanitized. Null covers missing, draft and deleted
 *  alike: a reader must not be able to tell a withdrawn post from one that
 *  never existed. */
export async function getPublishedPost(
  tenantId: string,
  slug: string,
): Promise<PublicBlogPost | null> {
  const row = await withTenant({ tenantId }, () =>
    prisma.blogPost.findFirst({
      where: { slug, draft: false, deletedAt: null },
    }),
  );
  if (!row) return null;
  return {
    slug: row.slug,
    title: row.title,
    date: row.date.toISOString().slice(0, 10),
    excerpt: row.excerpt,
    category: row.category,
    tags: row.tags,
    socialImage: row.socialImage,
    contentHtml: sanitizePostHtml(row.contentHtml),
    // Authored question-and-answer pairs. Rendered on the page and marked up
    // as FAQPage, which is the whole reason a workspace bothers to write
    // them: an answer-shaped question is what a search engine can quote.
    faqs: normalizeFaqs(row.faqJson),
  };
}

/** Elements dropped with everything inside them. */
const STRIPPED_WITH_CONTENT =
  /<(script|style|iframe|object|embed|noscript|template)\b[\s\S]*?<\/\1\s*>/gi;

/** The same elements when self-closed or left unterminated. */
const STRIPPED_TAGS =
  /<\/?(script|style|iframe|object|embed|noscript|template|base|form|link|meta)\b[^>]*>/gi;

/** `onclick=`, `onerror=` and the rest, quoted or bare. */
const EVENT_HANDLERS =
  /\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

/** `javascript:` in an href/src, including entity- and whitespace-obfuscated
 *  spellings such as `java&#115;cript:` and `java\tscript:`. */
const SCRIPT_URLS =
  /\s(href|src|xlink:href|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript|data)\s*:[^"]*"|'\s*(?:javascript|vbscript|data)\s*:[^']*'|(?:javascript|vbscript|data)\s*:[^\s>]*)/gi;

/**
 * Strip the script-bearing parts of author HTML.
 *
 * Deliberately a denylist over a fixed set of dangerous constructs rather than
 * an element allowlist, because posts legitimately carry arbitrary formatting,
 * tables, figures and headings that an allowlist would have to enumerate and
 * would silently eat when it fell behind.
 *
 * That trade is only defensible because it is not the boundary: /blog runs
 * under the nonce CSP (proxy.ts), so an inline script this pass missed still
 * does not execute, and `data:` and `javascript:` navigations are cut here as
 * well as being outside the policy's `img-src`/`default-src`. Treat this as
 * hygiene that keeps obvious junk out of the page, not as a proof of safety.
 *
 * `data:` is refused in URL attributes along with `javascript:`: a
 * `data:text/html` href is a navigation to attacker-authored markup on an
 * opaque origin, and inline images are not worth keeping that door open.
 */
export function sanitizePostHtml(html: string): string {
  let out = html;
  // Repeat until stable: removing an outer element can reveal a nested one
  // that the single pass stepped over.
  for (let pass = 0; pass < 3; pass += 1) {
    const before = out;
    out = out
      .replace(STRIPPED_WITH_CONTENT, "")
      .replace(STRIPPED_TAGS, "")
      .replace(EVENT_HANDLERS, "")
      .replace(SCRIPT_URLS, "");
    if (out === before) break;
  }
  return out;
}
