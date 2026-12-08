/**
 * The tenant's rate card, and the first write path it has ever had.
 *
 * RateCardEntry is what the AI estimator reads before it prices anything
 * (lib/estimator-context.ts). Until this route existed the table was writable
 * only by scripts/seed-owner-rate-card.ts, so a paying customer could not see
 * or correct the numbers their own estimates were built from.
 *
 * MONEY BOUNDARY. The column is integer cents. The UI speaks dollars, so the
 * conversion happens exactly once, here, on the way in (Math.round of an
 * already-quantized dollar value) and once on the way out (cents / 100):
 * the same seam app/api/estimates/catalog/route.ts uses.
 */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import {
  RateCardEntryError,
  createRateCardEntry,
  defaultCardIdentity,
  getDefaultRateCard,
  getOrCreateDefaultRateCard,
  isDuplicateRoleError,
  normalizeRateCardEntry,
  readRateCardState,
  updateRateCardMeta,
} from "@/lib/rate-cards";

async function GET_inner() {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    return NextResponse.json(await readRateCardState());
  } catch (error) {
    logError({ route: "GET /api/rate-cards" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const body = await request.json();
    const draft = normalizeRateCardEntry({
      category: body.category,
      role: body.role,
      unit: body.unit,
      // Dollars in, integer cents stored. `rate` is absent on a policy row and
      // normalizeRateCardEntry pins that to 0 before it reaches the column.
      rateCents: typeof body.rate === "number" ? Math.round(body.rate * 100) : body.rate,
      notes: body.notes,
    });

    const card = await getOrCreateDefaultRateCard(await defaultCardIdentity());
    await createRateCardEntry(card.id, draft);

    return NextResponse.json(await readRateCardState(), { status: 201 });
  } catch (error) {
    if (error instanceof RateCardEntryError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (isDuplicateRoleError(error)) {
      return NextResponse.json(
        { error: "This card already has a row with that name. Edit that one instead." },
        { status: 409 },
      );
    }
    logError({ route: "POST /api/rate-cards" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/** Rename the card or move its market. Both print into the estimator prompt. */
async function PATCH_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const body = await request.json();
    const card = await getDefaultRateCard();
    if (!card) {
      return NextResponse.json({ error: "No rate card yet" }, { status: 404 });
    }
    const updated = await updateRateCardMeta(card.card.id, {
      name: typeof body.name === "string" ? body.name : card.card.name,
      market: typeof body.market === "string" ? body.market : card.card.market,
    });
    if (!updated) {
      return NextResponse.json({ error: "No rate card yet" }, { status: 404 });
    }
    return NextResponse.json(await readRateCardState());
  } catch (error) {
    if (error instanceof RateCardEntryError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    logError({ route: "PATCH /api/rate-cards" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
export const PATCH = withTenantRoute(PATCH_inner);
