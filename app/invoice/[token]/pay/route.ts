/**
 * Turn a pay link into a Stripe Checkout Session and hand back its URL.
 *
 * Returns JSON and lets the caller navigate, rather than answering with a 303
 * to Stripe. That is not a style preference, it is the CSP: proxy.ts sets
 * `form-action 'self'` on the public surface, Chrome enforces form-action
 * ACROSS redirects, and a form that posts here and gets redirected off-origin
 * is refused by the browser after the session has already been created. The
 * client would sit on an unchanged page having been charged nothing, with a
 * dangling session on the company's Stripe account. lib/public-redirect.ts
 * carries the same lesson from the estimate approval flow.
 *
 * A script-initiated `window.location` assignment is not a form submission, so
 * it is unaffected by form-action, and nothing about the policy has to be
 * loosened for one button.
 *
 * POST rather than GET because creating a session is a write: a GET would let
 * a mail client's link prefetch open a Checkout Session every time the message
 * is scanned.
 */
import { NextResponse } from "next/server";
import { createPayCheckoutSession, PayLinkError } from "@/lib/client-invoice-pay";
import { logError } from "@/lib/logger";
import { resolveClientInvoicePayToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";

type RouteContext = { params: Promise<{ token: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const { token } = await context.params;

  const resolved = await resolveClientInvoicePayToken(token);
  if (!resolved) {
    return NextResponse.json({ error: "This payment link is not valid." }, { status: 404 });
  }

  try {
    const result = await withTenant({ tenantId: resolved.tenantId }, () =>
      createPayCheckoutSession(resolved.invoiceId),
    );

    if ("refusal" in result) {
      // The refusal's own client-facing wording, straight from the shared
      // rules. 409 rather than 400: nothing about the request was malformed,
      // the invoice's state simply changed since the page was rendered.
      return NextResponse.json(
        { error: result.refusal.payable ? "" : result.refusal.clientMessage },
        { status: 409 },
      );
    }

    return NextResponse.json({ url: result.url });
  } catch (error) {
    if (error instanceof PayLinkError) {
      logError({ route: "POST /invoice/[token]/pay" }, error);
      return NextResponse.json(
        { error: "Payment could not be started. Contact your producer." },
        { status: error.httpStatus },
      );
    }
    logError({ route: "POST /invoice/[token]/pay" }, error);
    return NextResponse.json(
      { error: "Payment could not be started. Contact your producer." },
      { status: 502 },
    );
  }
}
