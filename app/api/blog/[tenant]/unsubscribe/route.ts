import { NextResponse } from "next/server";
import { z } from "zod";
import { readBlogUnsubscribeToken } from "@/lib/blog-subscription";
import { resolveBlogTenant } from "@/lib/blog";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitGuard } from "@/lib/rate-limit";
import { withTenant } from "@/lib/tenant-context";

/**
 * Taking a reader off a workspace's blog list.
 *
 * POST, not GET, because mail scanners and link-preview bots fetch every URL in
 * a message: a GET that cleared the flag would unsubscribe people who never
 * clicked. /unsubscribe/[tenant] renders the page with the button; this is what
 * the button calls.
 *
 * ── It succeeds when the row is already off the list ──
 * A recipient who clicks the link in two different emails, or clicks twice,
 * must be told they are unsubscribed both times. The only failure this route
 * reports is a token it cannot verify.
 *
 * ── It never says whether the contact exists ──
 * A valid signature is proof enough of who is asking; a missing row is answered
 * exactly like a cleared one, so the endpoint cannot be used to test whether an
 * address is in a workspace's contacts.
 */

const bodySchema = z.object({ token: z.string().trim().min(1).max(512) });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenant: string }> },
) {
  // The same limit the subscribe form uses. A signed token is not a reason to
  // let one IP hammer the endpoint.
  const limited = await rateLimitGuard(RATE_LIMITS.blogSubscribe);
  if (limited.blocked) return limited.response;

  const { tenant: tenantSlug } = await params;
  const tenant = await resolveBlogTenant(tenantSlug);
  if (!tenant) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid link." }, { status: 400 });
  }

  const contactId = readBlogUnsubscribeToken(tenant.id, parsed.data.token);
  if (!contactId) {
    return NextResponse.json(
      { error: "This unsubscribe link is not valid." },
      { status: 400 },
    );
  }

  try {
    await withTenant({ tenantId: tenant.id, writable: true }, () =>
      // updateMany, so a row that is already off the list or no longer there
      // is not an error. There is nothing here for the caller to learn from a
      // count, so it is not returned.
      prisma.contact.updateMany({
        where: { id: contactId },
        data: { blogSubscriber: false },
      }),
    );
  } catch (error) {
    logError({ route: "POST /api/blog/[tenant]/unsubscribe" }, error);
    return NextResponse.json(
      { error: "That could not be saved. Try again." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
