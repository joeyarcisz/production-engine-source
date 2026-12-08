import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession, NoSessionError, withAppTenant } from "@/lib/app-auth";
import { BillingConflictError } from "@/lib/billing/checkout";
import { CREDIT_PACK_IDS, createCreditPackCheckout } from "@/lib/billing/credit-packs";
import { BillingConfigurationError } from "@/lib/billing/stripe";
import { logError } from "@/lib/logger";

const bodySchema = z.object({ packId: z.enum(CREDIT_PACK_IDS) });

/**
 * Start a Stripe Checkout page for one AI credit pack. OWNER-only, like plan
 * checkout (app/api/stripe/checkout/route.ts): it spends the company's money.
 * The credits arrive with the webhook once the payment clears, never here.
 */
export async function POST(request: Request): Promise<Response> {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "A valid credit pack is required." }, { status: 400 });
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
        const url = await createCreditPackCheckout({
          tenantId: ctx.tenantId,
          email: session.email,
          packId: parsed.data.packId,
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
    logError({ route: "POST /api/stripe/credit-packs" }, error);
    return NextResponse.json({ error: "Checkout could not be started." }, { status: 500 });
  }
}
