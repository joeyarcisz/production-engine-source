/**
 * Edit or remove one rate card entry.
 *
 * The id is a bare cuid on a [SCOPED] model, so every lookup under this route
 * runs findFirst inside the tenant scope (lib/rate-cards.ts). A 404 for a row
 * this workspace does not own is the correct answer and the only one that does
 * not confirm the row exists somewhere else.
 */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import {
  RateCardEntryError,
  deleteRateCardEntry,
  isDuplicateRoleError,
  normalizeRateCardEntry,
  readRateCardState,
  updateRateCardEntry,
} from "@/lib/rate-cards";

async function PUT_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    const body = await request.json();
    const draft = normalizeRateCardEntry({
      category: body.category,
      role: body.role,
      unit: body.unit,
      // Dollars to integer cents, once, at this boundary.
      rateCents: typeof body.rate === "number" ? Math.round(body.rate * 100) : body.rate,
      notes: body.notes,
    });

    const updated = await updateRateCardEntry(id, draft);
    if (!updated) {
      return NextResponse.json({ error: "Rate card entry not found" }, { status: 404 });
    }
    return NextResponse.json(await readRateCardState());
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
    logError({ route: "PUT /api/rate-cards/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    // Hard delete, not a soft flag. A rate card row has no active column: it
    // is prompt text, and a row the owner removed has to stop reaching the
    // model on the very next generation.
    const removed = await deleteRateCardEntry(id);
    if (!removed) {
      return NextResponse.json({ error: "Rate card entry not found" }, { status: 404 });
    }
    return NextResponse.json(await readRateCardState());
  } catch (error) {
    logError({ route: "DELETE /api/rate-cards/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PUT = withTenantRoute(PUT_inner);
export const DELETE = withTenantRoute(DELETE_inner);
