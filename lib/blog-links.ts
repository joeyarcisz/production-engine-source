/**
 * Blog URL construction, and nothing else.
 *
 * Split out of lib/blog.ts because the blog manager is a client component and
 * needs to build the same link the server does. lib/blog.ts imports Prisma and
 * the tenant context, so importing it from a "use client" file would pull the
 * database client into the browser bundle. This module has no imports at all
 * and is safe on both sides; lib/blog.ts re-exports it so server callers still
 * have one place to import from.
 *
 * The workspace slug is part of every blog path on purpose: blog posts are
 * tenant rows and two workspaces can both publish `how-we-budget`, so a
 * root-level `/blog/<post-slug>` would have to guess which one a reader meant.
 */

/** The public index of a workspace's posts. */
export function blogIndexPath(tenantSlug: string): string {
  return `/blog/${encodeURIComponent(tenantSlug)}`;
}

/** The public page for one post. */
export function blogPostPath(tenantSlug: string, postSlug: string): string {
  return `${blogIndexPath(tenantSlug)}/${encodeURIComponent(postSlug)}`;
}

/**
 * An absolute post URL, for email and anywhere else a path cannot travel.
 *
 * `siteUrl` is trimmed of a trailing slash so a configured
 * `NEXT_PUBLIC_APP_URL` of `https://x.com/` does not produce a double slash.
 * An empty `siteUrl` yields the path, which is still correct in-app.
 */
export function blogPostUrl(
  siteUrl: string,
  tenantSlug: string,
  postSlug: string,
): string {
  return `${siteUrl.replace(/\/+$/, "")}${blogPostPath(tenantSlug, postSlug)}`;
}
