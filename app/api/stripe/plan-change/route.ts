import { NextResponse } from "next/server";
import { z } from "zod";
import { NoSessionError, withAppTenant } from "@/lib/app-auth";
import { changeSubscriptionPlan } from "@/lib/billing/plan-change";
import { BillingConfigurationError } from "@/lib/billing/stripe";
import { SOLD_PLAN_KEYS } from "@/lib/billing/catalog";
import { logError } from "@/lib/logger";

const bodySchema = z.object({
  planTierKey: z.enum(SOLD_PLAN_KEYS),
});

/** Owner-only: changes the plan and seat count of a subscription the portal cannot change (lib/billing/plan-change.ts). */
export async function POST(request: Request): Promise<Response> {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a plan to change to." }, { status: 400 });
  }
  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (!idempotencyKey || !/^[a-zA-Z0-9_-]{8,100}$/.test(idempotencyKey)) {
    return NextResponse.json({ error: "A valid idempotency-key header is required." }, { status: 400 });
  }
  try {
    return await withAppTenant(
      async (ctx) => {
        const outcome = await changeSubscriptionPlan({
          tenantId: ctx.tenantId,
          planTierKey: parsed.data.planTierKey,
          idempotencyKey,
        });
        if (outcome.status === "payment_pending") {
          return NextResponse.json(
            {
              error:
                "The card needs another step before the change can go through, so nothing has changed yet. Open Manage billing to pay the invoice, and the new plan starts once it is paid.",
            },
            { status: 402 },
          );
        }
        return NextResponse.json(outcome);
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
    logError({ route: "POST /api/stripe/plan-change" }, error);
    return NextResponse.json({ error: "The plan could not be changed." }, { status: 500 });
  }
}
