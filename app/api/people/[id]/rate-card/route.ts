import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import {
  getActiveRateCard,
  updateRateCard,
  validateRateCardInput,
  PersonRateCardError,
} from "@/lib/people/rate-card";
import { logError } from "@/lib/logger";

/**
 * Phase 3: Standing rate card create/update endpoint.
 *
 * POST creates a first rate card or version-bumps the active card.
 * GET returns the active card (or null) for hydrating the form on the
 * client without re-mounting the server tree.
 *
 * Auth: getSessionUserFromRequest (lib/admin-auth, the donor-contract
 * adapter over native sessions). No middleware involved.
 */

async function requireUser() {
  const user = await getSessionUserFromRequest();
  return user;
}

async function GET_inner(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  try {
    const card = await getActiveRateCard(id);
    return NextResponse.json({ ok: true, card });
  } catch (err) {
    logError(
      { route: "GET /api/people/[id]/rate-card" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to load rate card" },
      { status: 500 },
    );
  }
}

async function POST_inner(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400 },
    );
  }

  let input;
  try {
    input = validateRateCardInput(id, raw);
  } catch (err) {
    if (err instanceof PersonRateCardError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { ok: false, error: "Validation failed" },
      { status: 400 },
    );
  }

  try {
    const card = await updateRateCard(input, user.id);
    return NextResponse.json({ ok: true, card });
  } catch (err) {
    logError(
      { route: "POST /api/people/[id]/rate-card" },
      err instanceof Error ? err : new Error(String(err)),
    );
    if (err instanceof PersonRateCardError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { ok: false, error: "Failed to save rate card" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
