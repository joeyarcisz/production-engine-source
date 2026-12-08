import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  derivedPostCounts,
  normalizeFaqs,
  postInputSchema,
} from "@/lib/blog-authoring";
import { zodMessage } from "@/lib/zod-message";

const actionSchema = z.object({ action: z.enum(["publish", "unpublish"]) });

/**
 * Editing a post is the same field set as creating one, with everything
 * optional, minus slug: the slug is the public URL and changing it silently
 * breaks every link already sent. Renaming is a delete and a create, and that
 * should be a decision, not a side effect of fixing a typo in the title.
 */
const editSchema = postInputSchema.partial().omit({ slug: true });

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;
  const { slug } = await params;
  const body = await request.json();
  const post = await prisma.blogPost.findFirst({
    where: { slug, deletedAt: null },
  });
  if (!post)
    return NextResponse.json({ error: "Post not found" }, { status: 404 });

  // A publish/unpublish request and a content edit are different shapes on the
  // same route. The action branch is unchanged: it is the only thing that
  // moves a post in or out of public view, and it stays the only writer of
  // publishedAt.
  const action = actionSchema.safeParse(body);
  if (action.success) {
    const publish = action.data.action === "publish";
    return NextResponse.json(
      await prisma.blogPost.update({
        where: { id: post.id },
        data: {
          draft: !publish,
          publishedViaOverride: publish,
          publishedAt: publish ? new Date() : null,
        },
      }),
    );
  }

  const parsed = editSchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error, "Invalid edit") },
      { status: 400 },
    );
  const edit = parsed.data;
  if (Object.keys(edit).length === 0)
    return NextResponse.json({ error: "Nothing to change" }, { status: 400 });

  // The two derived counts are recomputed from what the post will hold after
  // this edit, not from what was sent, so editing only the body still
  // refreshes the FAQ count and editing only the FAQs still refreshes the
  // link count.
  const faqs =
    edit.faqs !== undefined ? normalizeFaqs(edit.faqs) : normalizeFaqs(post.faqJson);
  const contentHtml = edit.contentHtml ?? post.contentHtml;
  const counts = derivedPostCounts({ contentHtml, faqs, slug: post.slug });

  return NextResponse.json(
    await prisma.blogPost.update({
      where: { id: post.id },
      data: {
        ...(edit.title !== undefined ? { title: edit.title } : {}),
        ...(edit.date !== undefined ? { date: new Date(edit.date) } : {}),
        ...(edit.excerpt !== undefined ? { excerpt: edit.excerpt } : {}),
        ...(edit.category !== undefined ? { category: edit.category } : {}),
        ...(edit.contentHtml !== undefined ? { contentHtml: edit.contentHtml } : {}),
        ...(edit.tags !== undefined ? { tags: edit.tags } : {}),
        ...(edit.socialImage !== undefined ? { socialImage: edit.socialImage } : {}),
        ...(edit.interactive !== undefined ? { interactive: edit.interactive } : {}),
        ...(edit.interactiveHeading !== undefined
          ? { interactiveHeading: edit.interactiveHeading }
          : {}),
        ...(edit.interactiveDescription !== undefined
          ? { interactiveDescription: edit.interactiveDescription }
          : {}),
        ...(edit.faqs !== undefined ? { faqJson: faqs } : {}),
        ...(edit.distributionLinkedIn !== undefined
          ? { distributionLinkedIn: edit.distributionLinkedIn }
          : {}),
        ...(edit.distributionTwitter !== undefined
          ? { distributionTwitter: edit.distributionTwitter }
          : {}),
        ...(edit.distributionInstagram !== undefined
          ? { distributionInstagram: edit.distributionInstagram }
          : {}),
        faqCount: counts.faqCount,
        internalLinkCount: counts.internalLinkCount,
      },
    }),
  );
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;
  const { slug } = await params;
  const post = await prisma.blogPost.findFirst({
    where: { slug, deletedAt: null },
  });
  if (!post)
    return NextResponse.json({ error: "Post not found" }, { status: 404 });
  await prisma.blogPost.update({
    where: { id: post.id },
    data: { deletedAt: new Date() },
  });
  return NextResponse.json({ success: true });
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
