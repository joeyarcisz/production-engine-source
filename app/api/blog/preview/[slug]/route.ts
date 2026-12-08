import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { slug } = await params;
  const post = await prisma.blogPost.findFirst({
    where: { slug, deletedAt: null },
  });
  if (!post)
    return NextResponse.json({ error: "Post not found" }, { status: 404 });
  return NextResponse.json({
    slug: post.slug,
    title: post.title,
    category: post.category,
    date: post.date.toISOString().slice(0, 10),
    excerpt: post.excerpt,
    tags: post.tags,
    content: post.contentHtml,
    interactive: post.interactive,
    interactiveHeading: post.interactiveHeading,
    interactiveDescription: post.interactiveDescription,
  });
}

export const GET = withTenantRoute(GET_inner);
