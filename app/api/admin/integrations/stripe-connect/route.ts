/**
 * The workspace's payout account: read it, start onboarding, disconnect it.
 *
 * Filed under /api/admin/integrations because that is what it is, connecting
 * an outside account to the workspace, and because that prefix already
 * resolves to the `system` section in lib/section-permissions.ts, the same
 * grant that opens /app/settings where the card lives. Deciding who may point
 * the company's incoming money at a bank account is the owner's decision, not
 * a financials-section one.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  BillingConfigurationError,
  disconnectPaymentAccount,
  getPaymentAccountView,
  onboardingUrls,
  refreshPaymentAccount,
  startPaymentAccountOnboarding,
} from "@/lib/billing/connect";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

const postSchema = z.object({
  action: z.enum(["start", "refresh"]).default("start"),
});

function view(v: Awaited<ReturnType<typeof getPaymentAccountView>>) {
  return {
    connected: v.connected,
    stripeAccountId: v.stripeAccountId,
    state: v.status.state,
    ready: v.status.ready,
    payoutsReady: v.status.payoutsReady,
    summary: v.status.summary,
    nextStep: v.status.nextStep,
    statusSyncedAt: v.statusSyncedAt?.toISOString() ?? null,
  };
}

/** Stripe errors carry customer-safe messages; anything else stays generic. */
function failure(route: string, error: unknown) {
  if (error instanceof BillingConfigurationError) {
    return NextResponse.json({ error: error.message }, { status: error.httpStatus });
  }
  logError({ route }, error);
  return NextResponse.json(
    { error: "Stripe could not be reached. Try again in a moment." },
    { status: 502 },
  );
}

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json(view(await getPaymentAccountView()));
}

async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;

  const parsed = postSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  try {
    if (parsed.data.action === "refresh") {
      return NextResponse.json(view(await refreshPaymentAccount()));
    }

    // Prefill only. Stripe collects and verifies its own identity data; these
    // two fields exist so the owner does not retype what the workspace knows.
    const config = await prisma.tenantConfig.findFirst({
      select: { companyName: true, replyToEmail: true, resendSenderEmail: true },
    });
    const { returnUrl, refreshUrl } = onboardingUrls();
    const started = await startPaymentAccountOnboarding({
      returnUrl,
      refreshUrl,
      // Reply-to first: it is the address the company already gives clients,
      // where the sender address may be a no-reply on a sending subdomain.
      email: config?.replyToEmail ?? config?.resendSenderEmail ?? null,
      businessName: config?.companyName ?? null,
    });
    return NextResponse.json({ url: started.url });
  } catch (error) {
    return failure("POST /api/admin/integrations/stripe-connect", error);
  }
}

async function DELETEInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    await disconnectPaymentAccount();
    return NextResponse.json(view(await getPaymentAccountView()));
  } catch (error) {
    return failure("DELETE /api/admin/integrations/stripe-connect", error);
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
export const DELETE = withTenantRoute(DELETEInner);
