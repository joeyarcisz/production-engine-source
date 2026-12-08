/**
 * A prospect's reply, landing on the opportunity it answers.
 *
 * Outbound opportunity mail carries reply-to `opp+<token>@<inbound domain>`
 * and stores that token on the OpportunityMessage row. Resend forwards the
 * reply here; the token identifies both the opportunity and the workspace, so
 * nothing in the payload has to be trusted for routing.
 *
 * The trust chain is two links and both are required:
 *
 *   1. The Svix signature proves the delivery came from Resend. Absent secret
 *      means rejected, not skipped (lib/opportunity-inbound.ts explains why
 *      the donor's fail-open branch is not copied here).
 *   2. The token proves which opportunity. It is 32 bytes of entropy from
 *      lib/tokens.ts, the same class as every other PE public token, and it
 *      resolves the tenant from the row it is stored on.
 *
 * The token lookup is the one read that cannot be tenant-scoped, because the
 * tenant is what it is being used to discover. That is the documented
 * lib/public-tokens.ts pattern, and it lives there for the same reason: the
 * tenancy gate quarantines unscoped reads to that one module.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveInboundReplyTokens } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { isWritable } from "@/lib/billing/enforcement";
import { logError, logWarn } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import {
  boundInboundText,
  candidateInboundTokens,
  readInboundText,
  signatureRejectionMessage,
  verifyResendSignature,
} from "@/lib/opportunity-inbound";

/**
 * Resend retries on a non-2xx. A delivery we understand but cannot file is
 * accepted rather than retried forever: an unknown token will still be unknown
 * on the fifth attempt.
 */
const ACCEPTED = NextResponse.json({ received: true });

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const verdict = verifyResendSignature({
      id: request.headers.get("svix-id"),
      timestamp: request.headers.get("svix-timestamp"),
      signature: request.headers.get("svix-signature"),
      rawBody,
      secret: process.env.RESEND_WEBHOOK_SIGNING_SECRET,
    });
    if (!verdict.ok) {
      logWarn(
        { route: "POST /api/webhooks/resend/inbound", reason: verdict.reason },
        signatureRejectionMessage(verdict.reason),
      );
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let event: { type?: string; data?: Record<string, unknown> };
    try {
      event = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }
    const payload = event.data ?? {};
    const tokens = candidateInboundTokens(payload);
    if (tokens.length === 0) return ACCEPTED;

    // The token is the only thing that names the workspace, so this read is
    // the one that cannot be scoped. It lives in lib/public-tokens.ts, which
    // is where the tenancy gate sanctions an unscoped token lookup.
    const message = await resolveInboundReplyTokens(tokens);
    if (!message) {
      logWarn(
        { route: "POST /api/webhooks/resend/inbound", reason: "unknown_token" },
        "Inbound reply carried a token no message claims",
      );
      return ACCEPTED;
    }
    if (!isWritable(message.tenantStatus)) {
      logWarn(
        { route: "POST /api/webhooks/resend/inbound", reason: "workspace_read_only" },
        "Dropped inbound reply for a read-only workspace",
      );
      return ACCEPTED;
    }

    const from =
      typeof payload.from === "string"
        ? payload.from
        : ((payload.from as { address?: string } | undefined)?.address ?? "");
    const subject =
      typeof payload.subject === "string" && payload.subject.trim()
        ? payload.subject
        : `Re: ${message.subject}`;
    const headerId =
      typeof payload.message_id === "string" ? payload.message_id : null;
    const inReplyTo =
      typeof payload.in_reply_to === "string"
        ? payload.in_reply_to
        : message.messageIdHeader;

    const SCOPE = { tenantId: message.tenantId, writable: true };
    await withTenant(SCOPE, async () => {
      // A provider may deliver the same webhook twice. The provider's own
      // message id is what makes a retry recognisable as the same reply.
      if (headerId) {
        const seen = await prisma.opportunityMessage.findFirst({
          where: {
            messageIdHeader: headerId,
            direction: "inbound",
          },
          select: { id: true },
        });
        if (seen) return;
      }

      await prisma.opportunityMessage.create({
        data: {
          tenantId: message.tenantId,
          opportunityId: message.opportunityId,
          contactId: message.contactId,
          direction: "inbound",
          status: "received",
          subject,
          bodyText: boundInboundText(readInboundText(payload)),
          fromAddress: from,
          toAddresses: message.toAddresses,
          messageIdHeader: headerId,
          inReplyToHeader: inReplyTo,
          receivedAt: new Date(),
        },
      });

      // A reply is the strongest touch there is. Clearing nextAction matches
      // what sending does: the producer decides the next step now that the
      // prospect has spoken.
      await prisma.opportunity.update({
        where: { id: message.opportunityId },
        data: { lastTouch: new Date(), nextAction: null },
      });

      await logActivity({
        tenantId: message.tenantId,
        type: "email_received",
        description: `Reply received from ${from || "a prospect"}`,
        opportunityId: message.opportunityId,
      });
    });

    return ACCEPTED;
  } catch (error) {
    logError({ route: "POST /api/webhooks/resend/inbound" }, error);
    // 500 so Resend retries: this is our fault, not a bad delivery.
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
