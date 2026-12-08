/**
 * Stripe Connect webhook, PUBLIC (Stripe → server), signature-verified on the
 * RAW body, idempotent through the StripeEvent primary key.
 *
 * A second endpoint rather than a branch inside /api/stripe/webhook, because
 * Stripe signs Connect deliveries with a DIFFERENT secret: they are configured
 * as a separate endpoint in the dashboard with its own signing key. One route
 * verifying against two secrets would have to try both, and "try the other
 * secret when the first fails" is how a webhook ends up accepting a signature
 * it should have refused.
 *
 * Unconfigured deployments answer 503, matching the platform webhook, so the
 * marketing site and the estimator run with no Connect env at all.
 */
import Stripe from "stripe";
import {
  processConnectEvent,
  type ConnectEventLike,
} from "@/lib/billing/connect-webhook";
import { logError } from "@/lib/logger";

// Signature verification makes no Stripe API calls, so a placeholder key is
// fine when STRIPE_SECRET_KEY is not set. Same reasoning as the platform hook.
let stripeClient: Stripe | undefined;
function getStripe(): Stripe {
  stripeClient ??= new Stripe(
    process.env.STRIPE_SECRET_KEY ?? "sk_placeholder_webhook_verify",
  );
  return stripeClient;
}

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  if (!secret) {
    return Response.json({ error: "Connect billing is not configured" }, { status: 503 });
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
    logError({ route: "POST /api/stripe/connect/webhook (signature)" }, err);
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    const result = await processConnectEvent(event as unknown as ConnectEventLike);
    return Response.json(result);
  } catch (err) {
    logError({ route: "POST /api/stripe/connect/webhook" }, err);
    // Non-2xx makes Stripe retry, which is right for a transient failure. The
    // states that will never succeed (unknown account, voided invoice, a
    // payment already recorded by hand) are answered 200 by the processor
    // itself rather than being retried forever.
    return Response.json({ error: "Processing failed" }, { status: 500 });
  }
}
