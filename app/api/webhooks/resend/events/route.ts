/**
 * Whether the call sheet actually arrived.
 *
 * `CallSheetRecipient` and `TalentCallSheetRecipient` both carry `emailStatus`,
 * `emailDeliveredAt` and an index on `emailProviderId` labelled "for
 * delivery-webhook correlation", and the send route says in as many words that
 * "webhook events later upgrade `sent` to `delivered`". Nothing did. The
 * producer's worklist groups a recipient as not delivered on `bounced`,
 * `complained` or `failed`, and only `failed` could ever be set: that is Resend
 * refusing the request, not a mailbox rejecting the mail. A real bounce left
 * the one person who never got the call sheet sitting in "sent, not opened"
 * beside everyone who simply had not read it yet.
 *
 * Same trust chain as the inbound reply webhook, and the same two links:
 *
 *   1. The Svix signature proves the delivery came from Resend. No secret
 *      means rejected, not skipped.
 *   2. The provider message id identifies the row, and the row identifies the
 *      workspace, so nothing in the payload is trusted for routing.
 *
 * The lookup is the one read that cannot be tenant-scoped, because the tenant
 * is what it is being used to find. It lives in lib/public-tokens.ts for
 * exactly the reason that module exists.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveDeliveryRecipient } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { isWritable } from "@/lib/billing/enforcement";
import { logError, logWarn } from "@/lib/logger";
import { applyEmailEvent, isLedgerEventType } from "@/lib/email-ledger";
import { maybeSendBounceAlert } from "@/lib/email-alerts";
import { trackServerEvent } from "@/lib/server-analytics";
import {
  nextDeliveryStatus,
  parseDeliveryEvent,
  readBounceReason,
} from "@/lib/email-delivery-events";
import {
  signatureRejectionMessage,
  verifyResendSignature,
} from "@/lib/opportunity-inbound";

const ROUTE = "POST /api/webhooks/resend/events";

/**
 * Resend retries on a non-2xx. A delivery we understand but cannot file is
 * accepted rather than retried forever: mail PE did not send will still be
 * mail PE did not send on the fifth attempt.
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
        { route: ROUTE, reason: verdict.reason },
        signatureRejectionMessage(verdict.reason),
      );
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Parsed only after the signature holds, so unsigned bytes are never fed
    // to a parser.
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      logWarn({ route: ROUTE }, "Signed delivery event was not JSON");
      return ACCEPTED;
    }

    const event = parseDeliveryEvent(payload);
    if (!event) return ACCEPTED;

    // Every email PE sends has a ledger row (lib/email-ledger.ts), so this is
    // where delivered, bounced, opened and clicked reach PE for all of them,
    // not only call sheets. The Svix id makes a Resend retry a no-op.
    const eventId = request.headers.get("svix-id");
    if (eventId && isLedgerEventType(event.type)) {
      const applied = await applyEmailEvent({
        eventId,
        providerId: event.emailId,
        type: event.type,
        at: event.at ?? new Date(),
        reason: readBounceReason(payload),
      });
      if (applied) {
        await maybeSendBounceAlert(applied);
        trackServerEvent(
          event.type.replace(".", "_"),
          { distinctId: "email-ledger", ...(applied.tenantId ? { tenantId: applied.tenantId } : {}) },
          {
            email_route: applied.route,
            email_ref_kind: applied.refKind,
            email_status: applied.status,
          },
        );
      }
    }

    if (!event.status) {
      // Opens, clicks and delays do not move a call sheet recipient's status
      // (lib/email-delivery-events.ts says why); the ledger above counts them.
      if (!isLedgerEventType(event.type)) {
        logWarn({ route: ROUTE, type: event.type }, "Delivery event not recorded");
      }
      return ACCEPTED;
    }

    const recipient = await resolveDeliveryRecipient(event.emailId);
    if (!recipient) return ACCEPTED;

    // A suspended workspace's rows are not written. The quiet accept is the
    // same posture the rest of PE's public surface takes: a webhook is not the
    // place to tell an outside party what a workspace's billing looks like.
    if (!isWritable(recipient.tenantStatus)) return ACCEPTED;

    const status = nextDeliveryStatus(recipient.emailStatus, event.status);
    // Already there, or the event would move the row backwards. A delivered
    // event arriving after a bounce must not erase the bounce.
    if (!status) return ACCEPTED;

    const at = event.at ?? new Date();
    const data = {
      emailStatus: status,
      ...(status === "delivered" ? { emailDeliveredAt: at } : {}),
      ...(status === "bounced" || status === "complained"
        ? {
            emailError:
              readBounceReason(payload) ??
              (status === "complained"
                ? "Recipient marked it as spam"
                : "The mail server rejected it"),
          }
        : {}),
    };

    await withTenant({ tenantId: recipient.tenantId }, async () => {
      // updateMany, not update: the scoping extension adds the tenant filter to
      // a where clause it can widen, and a row that moved workspaces between
      // the resolve and the write updates nothing rather than the wrong row.
      if (recipient.kind === "crew") {
        await prisma.callSheetRecipient.updateMany({
          where: { id: recipient.recipientId },
          data,
        });
      } else {
        await prisma.talentCallSheetRecipient.updateMany({
          where: { id: recipient.recipientId },
          data,
        });
      }
    });

    return ACCEPTED;
  } catch (error) {
    // Our own failure, so Resend should retry. Anything we understood and
    // chose not to file has already returned 200 above.
    logError({ route: ROUTE }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
