import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  blogIndexPath,
  blogPostPath,
  getPublishedPost,
  getPublishedPosts,
  resolveBlogTenant,
} from "@/lib/blog";
import { getRelatedPosts } from "@/lib/blog-related";
import { buildPageMetadata, SITE_URL, tenantContentRobots } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";

/**
 * One published post.
 *
 * The body is author-written HTML and is injected with
 * dangerouslySetInnerHTML, which is unavoidable: the manager stores rendered
 * HTML, not source. lib/blog.ts documents the two layers that make that
 * survivable: /blog runs under the nonce CSP so nothing inline executes, and
 * sanitizePostHtml drops the script-bearing constructs before it ever reaches
 * this component.
 *
 * The post's `interactive` iframe from the draft preview is deliberately not
 * rendered here. It is an arbitrary customer-supplied URL framed on the
 * platform's origin; the public frame-src does not allow it, so rendering the
 * element would produce a blocked frame and a console violation on every read.
 * Interactive companions stay in the authenticated preview until there is a
 * real allowlist behind them.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenant: string; slug: string }>;
}): Promise<Metadata> {
  const { tenant: tenantSlug, slug } = await params;
  const tenant = await resolveBlogTenant(tenantSlug);
  const post = tenant ? await getPublishedPost(tenant.id, slug) : null;
  if (!tenant || !post) {
    return { title: "Not found", robots: { index: false, follow: false } };
  }
  return buildPageMetadata({
    title: `${post.title} | ${tenant.companyName}`,
    description: post.excerpt,
    path: blogPostPath(tenantSlug, slug),
    // Indexable regardless of MARKETING_INDEXABLE. That switch governs when
    // Production Engine's own marketing pages enter search; a customer's post
    // is not one of those, and pressing publish is the decision that governs
    // this page. See tenantContentRobots in lib/seo.ts.
    robots: tenantContentRobots(),
    // The reader arrived to read this workspace's writing. A share card that
    // says "Production Engine" under their headline names the wrong publisher.
    siteName: tenant.companyName,
    article: { publishedTime: post.date },
    ...(post.socialImage ? { ogImage: post.socialImage } : {}),
  });
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ tenant: string; slug: string }>;
}) {
  const { tenant: tenantSlug, slug } = await params;
  const tenant = await resolveBlogTenant(tenantSlug);
  if (!tenant) notFound();
  const post = await getPublishedPost(tenant.id, slug);
  if (!post) notFound();

  // Every post ended at its tag list. A reader who finished one had no way
  // onward except the nav link back to the index, which makes each post a dead
  // end. This is the same catalog the index already reads.
  const related = getRelatedPosts(post, await getPublishedPosts(tenant.id));

  // Article structured data, the same shape /production-resources and /pricing
  // already publish. A blog post is the surface where this actually earns
  // something: it is what puts the headline, date, and publisher on the search
  // result rather than a bare title and URL. The author is the workspace,
  // never Production Engine.
  const canonical = `${SITE_URL}${blogPostPath(tenant.slug, post.slug)}`;
  const graph: Record<string, unknown>[] = [
    {
      "@type": "BlogPosting",
      headline: post.title,
      description: post.excerpt,
      datePublished: post.date,
      url: canonical,
      mainEntityOfPage: canonical,
      author: { "@type": "Organization", name: tenant.companyName },
      publisher: { "@type": "Organization", name: tenant.companyName },
      ...(post.socialImage ? { image: post.socialImage } : {}),
      ...(post.tags.length > 0 ? { keywords: post.tags.join(", ") } : {}),
    },
  ];

  // FAQPage only when the workspace actually wrote questions. The donor keeps
  // a set of house defaults to fall back on; those are its own marketing copy,
  // and inventing questions on someone else's blog would be putting words in
  // their mouth. No FAQs authored means no FAQ section and no FAQ markup.
  if (post.faqs.length > 0) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: post.faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    });
  }

  const jsonLd = { "@context": "https://schema.org", "@graph": graph };

  return (
    <div className="min-h-screen bg-black text-steel font-[family-name:var(--font-body)] flex flex-col">
      {/*
        Escaping "<" is not decoration. The post title and excerpt are author
        supplied, and a title containing "</script>" would otherwise close this
        block and start executing. Same guard the resource pages use.
      */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(jsonLd),
        }}
      />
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
          <Link
            href={blogIndexPath(tenant.slug)}
            className="font-[family-name:var(--font-heading)] font-bold text-sm tracking-[0.18em] uppercase hover:text-white transition-colors"
          >
            {tenant.companyName}
          </Link>
        </div>
      </nav>

      <main
        id="main-content"
        className="flex-1 w-full max-w-3xl mx-auto px-6 py-12 sm:py-16"
      >
        <div className="text-[10px] uppercase tracking-[0.3em] text-chrome">
          {post.category} &middot; {formatDate(post.date)}
        </div>
        <h1 className="mt-3 font-[family-name:var(--font-heading)] text-2xl sm:text-4xl leading-tight text-white">
          {post.title}
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted">
          {post.excerpt}
        </p>

        <article
          className="blog-content mt-10 text-sm leading-7 text-steel"
          dangerouslySetInnerHTML={{ __html: post.contentHtml }}
        />

        {related.length > 0 && (
          <section
            className="mt-12 border-t border-card-border pt-10"
            aria-labelledby="blog-related-heading"
          >
            <h2
              id="blog-related-heading"
              className="font-[family-name:var(--font-heading)] text-xl uppercase tracking-tight text-white sm:text-2xl"
            >
              Keep reading
            </h2>
            <ul className="mt-6 space-y-5">
              {related.map((item) => (
                <li key={item.slug}>
                  <div className="text-[10px] uppercase tracking-[0.3em] text-chrome">
                    {item.category} &middot; {formatDate(item.date)}
                  </div>
                  <h3 className="mt-1 font-[family-name:var(--font-heading)] text-base text-white sm:text-lg">
                    <Link
                      href={blogPostPath(tenant.slug, item.slug)}
                      className="transition-colors hover:text-steel"
                    >
                      {item.title}
                    </Link>
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted">
                    {item.excerpt}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {post.faqs.length > 0 && (
          <section
            className="mt-12 border-t border-card-border pt-10"
            aria-labelledby="blog-faq-heading"
          >
            <h2
              id="blog-faq-heading"
              className="font-[family-name:var(--font-heading)] text-xl sm:text-2xl uppercase tracking-tight text-white"
            >
              Common questions
            </h2>
            <div className="mt-6 space-y-6">
              {post.faqs.map((faq) => (
                <div key={faq.question}>
                  {/*
                    Text nodes, not dangerouslySetInnerHTML. The body is HTML
                    because that is what the column holds and what the editor
                    sends; these two fields are plain strings, so React escapes
                    them and there is nothing for sanitizePostHtml to miss.
                  */}
                  <h3 className="font-[family-name:var(--font-heading)] text-sm sm:text-base uppercase tracking-wide text-steel">
                    {faq.question}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">
                    {faq.answer}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {post.tags.length > 0 && (
          <div className="mt-12 flex flex-wrap gap-2 border-t border-card-border pt-6">
            {post.tags.map((tag) => (
              <span
                key={tag}
                className="text-[10px] uppercase tracking-[0.2em] text-chrome border border-card-border px-2 py-1"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        <div className="mt-10">
          <Link
            href={blogIndexPath(tenant.slug)}
            className="text-[10px] uppercase tracking-[0.3em] text-muted hover:text-steel transition-colors"
          >
            &larr; All posts
          </Link>
        </div>
      </main>
    </div>
  );
}
