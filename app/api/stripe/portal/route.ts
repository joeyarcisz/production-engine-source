import { NextResponse } from "next/server";
import { NoSessionError, withAppTenant } from "@/lib/app-auth";
import { portalConfigurationFor } from "@/lib/billing/portal-fit";
import { BillingConfigurationError, getBillingAppUrl, getStripeClient } from "@/lib/billing/stripe";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

export async function POST(): Promise<Response> {
  try {
    return await withAppTenant(
      async (ctx) => {
        const tenant = await prisma.tenant.findUnique({
          where: { id: ctx.tenantId },
          select: { stripeCustomerId: true },
        });
        if (!tenant?.stripeCustomerId) {
          return NextResponse.json(
            { error: "This workspace does not have a Stripe customer yet." },
            { status: 409 },
          );
        }
        // The Stripe account is shared with another product, and the account's
        // default portal offers THAT product's plans. A Production Engine
        // customer changing plan must only ever be offered Production Engine
        // plans, and only the ones the team fits, so the portal opens with
        // this product's configuration for the workspace's plan floor
        // (lib/billing/portal-plans.ts). With nothing configured it falls back
        // to the account default, which is what a sandbox has.
        const configuration = await portalConfigurationFor(ctx.tenantId);
        const session = await getStripeClient().billingPortal.sessions.create({
          customer: tenant.stripeCustomerId,
          ...(configuration ? { configuration } : {}),
          return_url: `${getBillingAppUrl()}/app/settings`,
        });
        return NextResponse.json({ url: session.url });
      },
      { role: "OWNER" },
    );
  } catch (error) {
    if (error instanceof NoSessionError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof BillingConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    if (error instanceof Error && "httpStatus" in error) {
      return NextResponse.json(
        { error: error.message },
        { status: Number((error as { httpStatus: number }).httpStatus) },
      );
    }
    logError({ route: "POST /api/stripe/portal" }, error);
    return NextResponse.json({ error: "Billing management could not be opened." }, { status: 500 });
  }
}
