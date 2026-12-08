/**
 * Stripe webhook endpoint, PUBLIC (Stripe → server), signature-verified on
 * the RAW body, idempotent via the StripeEvent PK (see
 * lib/billing/stripe-webhook.ts). Excluded from any future auth middleware.
 *
 * Unconfigured deployments (no STRIPE_WEBHOOK_SECRET) answer 503 so the
 * marketing site + estimator build and run without billing env.
 */
import Stripe from "stripe";
import {
  processStripeEvent,
  type StripeEventLike,
} from "../../../../lib/billing/stripe-webhook";
import { logError } from "../../../../lib/logger";
import { trackServerEvent } from "../../../../lib/server-analytics";

// Signature verification needs no real key, so a placeholder is fine when
// STRIPE_SECRET_KEY isn't set yet. With a real key the client is also handed
// to processStripeEvent, which reads subscription state back from Stripe
// instead of trusting the order events arrived in.
let stripeClient: Stripe | undefined;
function getStripe(): Stripe {
  stripeClient ??= new Stripe(process.env.STRIPE_SECRET_KEY ?? "sk_placeholder_webhook_verify");
  return stripeClient;
}

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return Response.json({ error: "Billing is not configured" }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return Response.json({ error: "Missing stripe-signature header" }, { status: 400 });
  }

  const payload = await request.text();
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(payload, signature, secret);
  } catch (err) {
    logError({ route: "POST /api/stripe/webhook (signature)" }, err);
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    const result = await processStripeEvent(
      event as unknown as StripeEventLike,
      process.env.STRIPE_SECRET_KEY?.trim() ? getStripe() : undefined,
    );
    if (result.handled && !result.duplicate && result.tenantId) {
      if (event.type === "checkout.session.completed") {
        trackServerEvent("checkout_completed", { distinctId: result.tenantId });
      }
      const subscriptionObject = event.data.object as { status?: unknown };
      if (
        event.type === "customer.subscription.updated" &&
        subscriptionObject.status === "active"
      ) {
        trackServerEvent("subscription_active", { distinctId: result.tenantId });
      }
    }
    return Response.json(result);
  } catch (err) {
    logError({ route: "POST /api/stripe/webhook" }, err);
    // Non-2xx makes Stripe retry, correct for transient processing failures.
    return Response.json({ error: "Processing failed" }, { status: 500 });
  }
}
