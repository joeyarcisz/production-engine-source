import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  blogIndexPath,
  blogPostPath,
  getPublishedPosts,
  resolveBlogTenant,
} from "@/lib/blog";
import { buildPageMetadata, tenantContentRobots } from "@/lib/seo";
import { BlogSubscribeForm } from "./BlogSubscribeForm";

/**
 * A workspace's published posts.
 *
 * Branded to the workspace, not to Production Engine: the reader arrived from
 * a customer's newsletter to read that customer's writing, and the platform is
 * not the publisher here. Same reasoning as the public crew-intake page, which
 * already draws TenantConfig branding rather than PE's.
 *
 * Indexable, and deliberately not on the MARKETING_INDEXABLE switch. That
 * switch is the owner's decision about when Production Engine's own marketing
 * pages enter search results, and it was applied here on the reasoning that
 * the whole public site should open at one moment. Wrong reasoning: this is
 * not our page. A customer pressing publish has made the only decision that
 * governs it, and a noindex tag would quietly withhold what they published
 * for. See tenantContentRobots in lib/seo.ts.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenant: string }>;
}): Promise<Metadata> {
  const { tenant: tenantSlug } = await params;
  const tenant = await resolveBlogTenant(tenantSlug);
  // An unresolved slug renders notFound() below, so there is nothing here for
  // a crawler to keep. Only a real workspace gets the indexable answer.
  if (!tenant) {
    return { title: "Not found", robots: { index: false, follow: false } };
  }
  return buildPageMetadata({
    title: `Blog | ${tenant.companyName}`,
    description: `Notes and articles from ${tenant.companyName}.`,
    path: blogIndexPath(tenantSlug),
    robots: tenantContentRobots(),
    siteName: tenant.companyName,
  });
}

function formatDate(iso: string): string {
  // The stored value is a plain YYYY-MM-DD day, so it is parsed as UTC and
  // formatted in UTC. Reading it in the viewer's zone would show the previous
  // day to anyone west of Greenwich.
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default async function BlogIndexPage({
  params,
}: {
  params: Promise<{ tenant: string }>;
}) {
  const { tenant: tenantSlug } = await params;
  const tenant = await resolveBlogTenant(tenantSlug);
  if (!tenant) notFound();
  const posts = await getPublishedPosts(tenant.id);

  return (
    <div className="min-h-screen bg-black text-steel font-[family-name:var(--font-body)] flex flex-col">
      <nav className="border-b border-card-border">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center gap-3">
          {tenant.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={tenant.logoUrl}
              alt=""
              className="h-8 w-auto object-contain"
            />
          ) : null}
          <span className="font-[family-name:var(--font-heading)] font-bold text-sm tracking-[0.18em] uppercase">
            {tenant.companyName}
          </span>
        </div>
      </nav>

      <main
        id="main-content"
        className="flex-1 w-full max-w-3xl mx-auto px-6 py-12 sm:py-16"
      >
        <h1 className="font-[family-name:var(--font-heading)] text-2xl sm:text-3xl uppercase tracking-[0.18em] text-white">
          Blog
        </h1>

        {posts.length === 0 ? (
          <p className="mt-8 text-sm text-muted">
            No posts have been published yet.
          </p>
        ) : (
          <ul className="mt-10 space-y-10">
            {posts.map((post) => (
              <li key={post.slug}>
                <div className="text-[10px] uppercase tracking-[0.3em] text-chrome">
                  {post.category} &middot; {formatDate(post.date)}
                </div>
                <h2 className="mt-2 font-[family-name:var(--font-heading)] text-xl text-white">
                  <Link
                    href={blogPostPath(tenant.slug, post.slug)}
                    className="hover:text-steel transition-colors"
                  >
                    {post.title}
                  </Link>
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {post.excerpt}
                </p>
              </li>
            ))}
          </ul>
        )}

        {/*
         * Below the posts, not above them. The reader came to read; asking for
         * an address before they have seen anything is the interstitial pattern
         * this product does not use.
         */}
        <div className="mt-16 border-t border-card-border pt-8">
          <BlogSubscribeForm
            tenantSlug={tenant.slug}
            companyName={tenant.companyName}
          />
        </div>
      </main>
    </div>
  );
}
