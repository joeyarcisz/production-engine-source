import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { blogPostUrl, currentTenantBlogSlug } from "@/lib/blog";
import {
  blogUnsubscribeToken,
  blogUnsubscribeUrl,
  usableMailingAddress,
} from "@/lib/blog-subscription";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import {
  emailDeliveryFailureStatus,
  isEmailAccepted,
  sendEmail,
} from "@/lib/resend-client";
import { withTenantRoute } from "@/lib/route-tenant";

const bodySchema = z.object({ slug: z.string().min(1) });
const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => {
    const map: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return map[character] ?? character;
  });

async function POST_inner(request: Request) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;
  const parsed = bodySchema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json({ error: "Invalid post" }, { status: 400 });
  const [post, subscribers, config] = await Promise.all([
    prisma.blogPost.findFirst({
      where: { slug: parsed.data.slug, draft: false, deletedAt: null },
    }),
    prisma.contact.findMany({
      where: { blogSubscriber: true, deletedAt: null, email: { not: null } },
      // The id joined the select for the unsubscribe token: it is what the
      // signature in lib/blog-subscription.ts covers.
      select: { id: true, email: true },
    }),
    prisma.tenantConfig.findFirst({
      select: {
        resendSenderEmail: true,
        companyName: true,
        mailingAddress: true,
      },
    }),
  ]);
  if (!post)
    return NextResponse.json(
      { error: "Published post not found" },
      { status: 404 },
    );
  if (subscribers.length === 0) return NextResponse.json({ sent: 0 });
  const from = config?.resendSenderEmail ?? process.env.PE_MAIL_FROM;
  if (!from)
    return NextResponse.json(
      { error: "Email sender is not configured" },
      { status: 503 },
    );
  // The subscriber link has to be absolute and it has to resolve. It used to
  // be built inline as `${siteUrl}/blog/${slug}`, a path this app never served,
  // so every notification mailed a 404 to a real contact. blogPostUrl is the
  // one builder, shared with the manager's own link.
  const siteUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  const { tenantId } = requireTenant();
  const tenantSlug = await currentTenantBlogSlug();
  if (!tenantSlug)
    return NextResponse.json(
      { error: "Workspace could not be resolved" },
      { status: 500 },
    );
  const postUrl = blogPostUrl(siteUrl, tenantSlug, post.slug);

  // A broadcast to a subscriber list is commercial email, and CAN-SPAM wants a
  // valid physical address on it. PE had nowhere to keep one, so every message
  // this route ever sent was missing it. Refusing is the honest answer: the
  // alternative is printing the platform's address on a customer's mail, or
  // sending without one and telling nobody.
  const mailingAddress = usableMailingAddress(config?.mailingAddress);
  if (!mailingAddress) {
    return NextResponse.json(
      {
        error:
          "Add your workspace's mailing address in Settings before emailing subscribers. Bulk email has to carry a real postal address.",
      },
      { status: 422 },
    );
  }

  const results = await Promise.all(
    subscribers.flatMap((subscriber) =>
      subscriber.email
        ? [
            sendEmail(
              {
                from,
                to: subscriber.email,
                subject: post.title,
                // Every message carries its own recipient's opt-out. One shared
                // link would unsubscribe whoever clicked it first, so the token
                // is minted per contact inside this loop.
                html:
                  `<h1>${escapeHtml(post.title)}</h1>` +
                  `<p>${escapeHtml(post.excerpt)}</p>` +
                  `<p><a href="${escapeHtml(postUrl)}">Read the article</a></p>` +
                  `<hr /><p style="font-size:12px;color:#666">` +
                  `You are receiving this because you subscribed to updates from ` +
                  `${escapeHtml(config?.companyName ?? tenantSlug)}. ` +
                  `<a href="${escapeHtml(
                    blogUnsubscribeUrl(
                      siteUrl,
                      tenantSlug,
                      blogUnsubscribeToken(tenantId, subscriber.id),
                    ),
                  )}">Unsubscribe</a>.` +
                  `<br />${escapeHtml(mailingAddress)}</p>`,
              },
              { route: "POST /api/blog/notify" },
            ),
          ]
        : [],
    ),
  );
  const accepted = results.filter(isEmailAccepted);
  if (accepted.length === 0 && results.length > 0) {
    const failure = results[0];
    return NextResponse.json(
      {
        error: failure.error ?? "Email provider did not accept any messages",
        sent: 0,
        failed: results.length,
      },
      { status: emailDeliveryFailureStatus(failure) },
    );
  }
  return NextResponse.json({
    sent: accepted.length,
    failed: results.length - accepted.length,
  });
}

export const POST = withTenantRoute(POST_inner);
