import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveBlogTenant } from "@/lib/blog";
import { isBlockedTestEmail } from "@/lib/email-blocklist";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitGuard } from "@/lib/rate-limit";
import { withTenant } from "@/lib/tenant-context";

/**
 * A reader asking a workspace to mail them its new posts.
 *
 * `Contact.blogSubscriber` had no writer anywhere in Production Engine, in
 * either direction, while POST /api/blog/notify read it and broadcast to it.
 * The blog manager showed the subscriber count and it could only ever be zero.
 * `RATE_LIMITS.blogSubscribe` was already declared for this route and had no
 * route behind it.
 *
 * ── This is a public write into a customer's address book ──
 * Which is why it is narrow. It sets exactly one boolean on exactly one row,
 * matched on the submitted email inside the workspace's own scope. A stranger
 * can create a Contact carrying an email and a subscription and nothing else:
 * no name they chose for themselves, no company, no note. Everything a producer
 * would read as their own research stays out of reach.
 *
 * ── Single opt-in, with a working way out ──
 * There is no confirmation email. That is the deliberate line: a workspace's
 * reader typed their address into that workspace's own blog page, every message
 * carries an unsubscribe link (lib/blog-subscription.ts), and the notify route
 * refuses to send until the workspace has a postal address on file. Double
 * opt-in would be stronger and is a larger build; it is not what stands between
 * this feature and a recipient who cannot get out.
 *
 * ── The response never says whether the address was already known ──
 * Same answer for a new subscriber, a returning one, and an address that
 * already belongs to a client of that workspace. Otherwise this page answers
 * "is <person> in your contacts?" for anyone who asks.
 */

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
});

/** One answer for every outcome. See the note above. */
const ACCEPTED = {
  ok: true,
  message: "You are on the list. Every email has an unsubscribe link.",
} as const;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenant: string }> },
) {
  const limited = await rateLimitGuard(RATE_LIMITS.blogSubscribe);
  if (limited.blocked) return limited.response;

  const { tenant: tenantSlug } = await params;
  const tenant = await resolveBlogTenant(tenantSlug);
  if (!tenant) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter an email address." },
      { status: 400 },
    );
  }
  const { email } = parsed.data;
  // The same list that keeps example.com out of every other send path. A
  // blocked address is answered like any other, so the form does not become a
  // probe for what the blocklist holds.
  if (isBlockedTestEmail(email)) return NextResponse.json(ACCEPTED);

  try {
    await withTenant({ tenantId: tenant.id, writable: true }, async () => {
      const existing = await prisma.contact.findFirst({
        where: { email, deletedAt: null },
        select: { id: true, blogSubscriber: true },
      });
      if (existing) {
        if (!existing.blogSubscriber) {
          await prisma.contact.update({
            where: { id: existing.id },
            data: { blogSubscriber: true },
          });
        }
        return;
      }
      await prisma.contact.create({
        data: {
          tenantId: tenant.id,
          // The address is the only thing this stranger gets to write. The name
          // is derived from it so the producer's list stays readable without
          // taking free text from the open web.
          name: email,
          email,
          blogSubscriber: true,
        },
      });
    });
  } catch (error) {
    logError({ route: "POST /api/blog/[tenant]/subscribe" }, error);
    return NextResponse.json(
      { error: "That could not be saved. Try again." },
      { status: 500 },
    );
  }

  return NextResponse.json(ACCEPTED);
}
