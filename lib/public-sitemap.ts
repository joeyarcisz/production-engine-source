import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { blogIndexPath, blogPostPath } from "@/lib/blog-links";
import { SITE_URL } from "@/lib/seo";

/**
 * The customer pages a workspace publishes, for the sitemap.
 *
 * robots.txt allows `/blog/` unconditionally, on the reasoning that a
 * workspace's own pages were never the marketing gate's business. The sitemap
 * never learned about them, so a workspace's blog could be crawlable and
 * unannounced.
 *
 * ── No unscoped read of anyone's content ──
 *
 * `Tenant` is a root model, so enumerating workspaces is the same pre-tenant
 * read every public route already does. Everything after that runs inside
 * `withTenant`, one workspace at a time. No unscoped client is reached for,
 * and no query can see two workspaces' rows at once.
 *
 * ── Only what is already public ──
 *
 * The same published check the blog reads. A post a workspace has not
 * published cannot be discovered here, and a workspace that publishes nothing
 * contributes no URLs at all, not even its index page: a sitemap entry for an
 * empty blog is an invitation to a page with nothing on it.
 *
 * ── Suspended workspaces ──
 *
 * A workspace that cannot be written to can still be read, which is the whole
 * point of the readable/writable split in lib/billing/enforcement.ts. What is
 * excluded here is the statuses that block access outright, because asking
 * Google to crawl a page PE will not serve is how a customer's blog gets
 * indexed as an error.
 */

/** A ceiling, so one workspace with a huge catalog cannot crowd out the rest. */
const MAX_URLS_PER_TENANT = 2_000;

function absolute(path: string): string {
  return `${SITE_URL}${path}`;
}

export async function buildTenantContentSitemap(): Promise<MetadataRoute.Sitemap> {
  // Root model, and the slug is already public: it is in the URL of every page
  // this function is about.
  const tenants = await prisma.tenant.findMany({
    where: { status: { notIn: ["SUSPENDED", "CANCELED"] } },
    select: { id: true, slug: true },
    orderBy: { createdAt: "asc" },
  });

  const entries: MetadataRoute.Sitemap = [];

  for (const tenant of tenants) {
    const scoped = await withTenant({ tenantId: tenant.id }, async () => {
      const posts = await prisma.blogPost.findMany({
        // The same filter lib/blog.ts publishes on: draft cleared, not
        // deleted. A sitemap that used a different definition of published
        // would eventually announce a post the page itself 404s.
        where: { draft: false, deletedAt: null },
        select: { slug: true, updatedAt: true },
        orderBy: { date: "desc" },
        take: MAX_URLS_PER_TENANT,
      });
      return { posts };
    });

    if (scoped.posts.length > 0) {
      entries.push({
        url: absolute(blogIndexPath(tenant.slug)),
        lastModified: scoped.posts[0].updatedAt,
        changeFrequency: "weekly",
        priority: 0.6,
      });
      for (const post of scoped.posts) {
        entries.push({
          url: absolute(blogPostPath(tenant.slug, post.slug)),
          lastModified: post.updatedAt,
          changeFrequency: "monthly",
          priority: 0.5,
        });
      }
    }
  }

  return entries;
}
