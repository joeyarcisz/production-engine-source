import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession, NoSessionError, withAppTenant } from "@/lib/app-auth";
import { BillingConflictError, createSubscriptionCheckout } from "@/lib/billing/checkout";
import { BillingConfigurationError } from "@/lib/billing/stripe";
import { SOLD_PLAN_KEYS } from "@/lib/billing/catalog";
import { logError } from "@/lib/logger";

const bodySchema = z.object({
  // Only the plan that is sold. Free has no subscription and the retired tiers
  // are not sold, so neither is ever a checkout choice.
  planTierKey: z.enum(SOLD_PLAN_KEYS),
  interval: z.enum(["monthly", "yearly"]),
});

export async function POST(request: Request): Promise<Response> {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "A valid plan and billing interval are required." }, { status: 400 });
  }
  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (!idempotencyKey || !/^[a-zA-Z0-9_-]{8,100}$/.test(idempotencyKey)) {
    return NextResponse.json({ error: "A valid idempotency-key header is required." }, { status: 400 });
  }

  try {
    const session = await getSession();
    if (!session) throw new NoSessionError();
    return await withAppTenant(
      async (ctx) => {
        const url = await createSubscriptionCheckout({
          tenantId: ctx.tenantId,
          email: session.email,
          planTierKey: parsed.data.planTierKey,
          interval: parsed.data.interval,
          idempotencyKey,
        });
        return NextResponse.json({ url });
      },
      { role: "OWNER" },
    );
  } catch (error) {
    if (error instanceof NoSessionError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof BillingConfigurationError || error instanceof BillingConflictError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    if (error instanceof Error && "httpStatus" in error) {
      return NextResponse.json(
        { error: error.message },
        { status: Number((error as { httpStatus: number }).httpStatus) },
      );
    }
    logError({ route: "POST /api/stripe/checkout" }, error);
    return NextResponse.json({ error: "Checkout could not be started." }, { status: 500 });
  }
}
