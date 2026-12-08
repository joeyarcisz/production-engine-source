/**
 * Create a blog post.
 *
 * This route is the front door the blog subsystem never had. The manager, the
 * public index, the post pages, the sitemap entries and the subscriber count
 * were all built against a BlogPost table that nothing in the repository could
 * write to, so it was empty in every tenant. The donor authors posts as files
 * in content/blog, which is not something a paying workspace can do.
 *
 * Posts are always created as drafts. Publishing stays where it already lives,
 * the PATCH action next door, so there is exactly one path that can put a post
 * in front of the public and one place that records publishedAt.
 */
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { withTenantRoute } from "@/lib/route-tenant";
import { logError } from "@/lib/logger";
import {
  derivedPostCounts,
  normalizeFaqs,
  postInputSchema,
  slugifyTitle,
} from "@/lib/blog-authoring";
import { zodMessage } from "@/lib/zod-message";

async function POST_inner(request: Request) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;

  try {
    const parsed = postInputSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: zodMessage(parsed.error, "Invalid post") },
        { status: 400 },
      );
    }
    const input = parsed.data;
    const slug = input.slug ?? slugifyTitle(input.title);
    if (!slug) {
      return NextResponse.json(
        { error: "That title does not produce a usable URL. Set a slug." },
        { status: 400 },
      );
    }

    const clash = await prisma.blogPost.findFirst({
      where: { slug, deletedAt: null },
      select: { id: true },
    });
    if (clash) {
      return NextResponse.json(
        { error: "A post already uses that URL in this workspace." },
        { status: 409 },
      );
    }

    const faqs = normalizeFaqs(input.faqs);
    const counts = derivedPostCounts({
      contentHtml: input.contentHtml,
      faqs,
      slug,
    });

    // Scalar tenantId, never a nested connect: the scoping extension stamps it
    // and an unchecked create is what accepts the scalar.
    const post = await prisma.blogPost.create({
      data: {
        tenantId: requireTenant().tenantId,
        slug,
        title: input.title,
        date: input.date ? new Date(input.date) : new Date(),
        excerpt: input.excerpt,
        category: input.category,
        contentHtml: input.contentHtml,
        tags: input.tags ?? [],
        socialImage: input.socialImage ?? null,
        interactive: input.interactive ?? null,
        interactiveHeading: input.interactiveHeading ?? null,
        interactiveDescription: input.interactiveDescription ?? null,
        faqJson: faqs,
        faqCount: counts.faqCount,
        internalLinkCount: counts.internalLinkCount,
        distributionLinkedIn: input.distributionLinkedIn ?? null,
        distributionTwitter: input.distributionTwitter ?? [],
        distributionInstagram: input.distributionInstagram ?? null,
        draft: true,
      },
    });

    return NextResponse.json(post, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/blog/posts" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
