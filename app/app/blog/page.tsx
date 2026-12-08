import BlogManager, {
  type BlogManagerPost,
} from "@/components/admin/BlogManager";
import {
  AdminPaperHeader,
  AdminPaperPage,
} from "@/components/admin/AdminPaper";
import { currentTenantBlogSlug } from "@/lib/blog";
import { normalizeFaqs } from "@/lib/blog-authoring";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Blog manager · Production Engine" };

function readiness(post: {
  draft: boolean;
  socialImage: string | null;
  faqCount: number;
  internalLinkCount: number;
  distributionLinkedIn: string | null;
  distributionTwitter: string[];
  distributionInstagram: string | null;
}) {
  const missing: string[] = [];
  const hasKit = Boolean(
    post.distributionLinkedIn ||
    post.distributionTwitter.length ||
    post.distributionInstagram,
  );
  if (!hasKit) missing.push("distribution kit");
  if (!post.socialImage) missing.push("social image");
  if (post.faqCount === 0) missing.push("authored FAQs");
  if (post.internalLinkCount === 0) missing.push("internal links");
  if (post.draft) missing.push("published");
  const score = Math.round(((5 - missing.length) / 5) * 100);
  return {
    score,
    band: (score >= 80 ? "ready" : score >= 40 ? "partial" : "blocked") as
      "ready" | "partial" | "blocked",
    missing,
  };
}

export default async function AdminBlogPage() {
  const data = await runPageInTenantScope(async () => {
    const [rows, subscriberCount, tenantSlug] = await Promise.all([
      prisma.blogPost.findMany({
        where: { deletedAt: null },
        orderBy: { date: "desc" },
      }),
      prisma.contact.count({
        where: { blogSubscriber: true, deletedAt: null },
      }),
      // Public post links carry the workspace, so the manager needs the slug.
      currentTenantBlogSlug(),
    ]);
    const posts: BlogManagerPost[] = rows.map((post) => ({
      slug: post.slug,
      title: post.title,
      date: post.date.toISOString().slice(0, 10),
      excerpt: post.excerpt,
      category: post.category,
      draft: post.draft,
      interactive: post.interactive,
      socialImage: post.socialImage,
      faqCount: post.faqCount,
      internalLinkCount: post.internalLinkCount,
      hasDistributionKit: Boolean(
        post.distributionLinkedIn ||
        post.distributionTwitter.length ||
        post.distributionInstagram,
      ),
      publishedViaOverride: post.publishedViaOverride,
      contentHtml: post.contentHtml,
      tags: post.tags,
      faqs: normalizeFaqs(post.faqJson),
      readiness: readiness(post),
      distributionKit: {
        linkedin: post.distributionLinkedIn,
        twitter: post.distributionTwitter,
        instagram: post.distributionInstagram,
      },
    }));
    return { posts, subscriberCount, tenantSlug };
  });

  return (
    <AdminPaperPage width="wide">
      <AdminPaperHeader title="Blog Manager" meta="Content" />
      <BlogManager
        posts={data?.posts ?? []}
        subscriberCount={data?.subscriberCount ?? 0}
        tenantSlug={data?.tenantSlug ?? null}
        socialConfig={{
          twitter: Boolean(process.env.X_ACCESS_TOKEN),
          linkedin: Boolean(
            process.env.LINKEDIN_ACCESS_TOKEN &&
            process.env.LINKEDIN_AUTHOR_URN,
          ),
          instagram: Boolean(
            process.env.INSTAGRAM_ACCESS_TOKEN &&
            process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID,
          ),
        }}
      />
    </AdminPaperPage>
  );
}
