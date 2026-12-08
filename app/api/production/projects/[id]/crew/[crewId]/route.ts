import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import {
  syncProjectCrewToBudgetLine,
  removeBudgetLineForProjectCrew,
} from "@/lib/project-crew-sync";
import { syncProjectCrewPaymentCost } from "@/lib/crew-payment-cost";
import { syncCrewPaySupersession } from "@/lib/crew-pay-supersession";
import { projectCrewInputError } from "@/lib/project-crew-input";
import { DealTermsPatchSchema, dealTermsError, mergeDealTerms } from "@/lib/crew-deal-terms";
import { zodMessage } from "@/lib/zod-message";

// PE seam (C2): rows store integer cents; the donor payload keeps its dollar
// dayRate/kitFee keys, re-exposed once at the response boundary.
function withCrewRateAliases<T extends { dayRateCents?: number | null; kitFeeCents?: number | null }>(
  row: T,
) {
  return {
    ...row,
    dayRate: row.dayRateCents != null ? row.dayRateCents / 100 : null,
    kitFee: row.kitFeeCents != null ? row.kitFeeCents / 100 : null,
  };
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; crewId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, crewId } = await params;
    const existing = await prisma.projectCrew.findFirst({ where: { id: crewId, projectId: id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const inputError = projectCrewInputError(body, "update");
    if (inputError) return NextResponse.json({ error: inputError }, { status: 400 });

    // Working terms travel as one object in column units (hours, percent,
    // cents). The cross-field rules are checked on the merged result: a patch
    // that moves only overtime can still land past a double-time start saved
    // earlier.
    let dealTermsData: Record<string, number | null> = {};
    if (body.dealTerms !== undefined) {
      const parsedTerms = DealTermsPatchSchema.safeParse(body.dealTerms);
      if (!parsedTerms.success) {
        return NextResponse.json({ error: zodMessage(parsedTerms.error) }, { status: 400 });
      }
      const merged = mergeDealTerms(existing, parsedTerms.data);
      const termsError = dealTermsError(merged);
      if (termsError) return NextResponse.json({ error: termsError }, { status: 400 });
      dealTermsData = parsedTerms.data as Record<string, number | null>;
    }

    const data: Record<string, unknown> = { ...dealTermsData };
    if (body.name !== undefined) data.name = body.name.trim();
    if (body.role !== undefined) data.role = body.role.trim();
    if (body.crewMemberId !== undefined) data.crewMemberId = body.crewMemberId || null;
    // PE seam (C2): payload is donor dollars; rows store integer cents.
    if (body.dayRate !== undefined)
      data.dayRateCents = body.dayRate != null ? Math.round(Number(body.dayRate) * 100) : null;
    if (body.kitFee !== undefined)
      data.kitFeeCents = body.kitFee != null ? Math.round(Number(body.kitFee) * 100) : null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.bookingStatus !== undefined) {
      const allowed = ["suggested", "held", "booked", "cancelled", "paid"];
      data.bookingStatus =
        body.bookingStatus === null
          ? null
          : allowed.includes(body.bookingStatus)
            ? body.bookingStatus
            : existing.bookingStatus;
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.crewMember, body.crewMemberId || null);
    if (deniedRelation) return deniedRelation;

    const crew = await prisma.projectCrew.update({
      where: { id: crewId, projectId: id },
      data,
    });

    // Phase 6: re-sync the BudgetLineItem so role/name/rate edits flow through.
    try {
      await syncProjectCrewToBudgetLine(crewId);
    } catch (syncErr) {
      logError({ route: "PATCH /api/production/projects/[id]/crew/[crewId] (budget sync)" }, syncErr);
    }

    // The budget line above is the PLAN. Marking someone paid is an ACTUAL,
    // and until this call existed it went nowhere: Costs So Far reads the
    // commitment ledger, so a project could show crew recorded paid and still
    // report $0 spent. Runs on every PATCH, not only the paid transition, so
    // a rate edited after payment corrects the recorded cost.
    try {
      await syncProjectCrewPaymentCost(crewId);
    } catch (syncErr) {
      logError({ route: "PATCH /api/production/projects/[id]/crew/[crewId] (payment cost)" }, syncErr);
    }

    return NextResponse.json(withCrewRateAliases(crew));
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/crew/[crewId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; crewId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, crewId } = await params;
    const existing = await prisma.projectCrew.findFirst({ where: { id: crewId, projectId: id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Phase 6: drop any synced BudgetLineItem first. No FK between
    // BudgetLineItem.sourceProjectCrewId and ProjectCrew, so we have to
    // clean it up explicitly or it becomes a ghost row.
    try {
      await removeBudgetLineForProjectCrew(crewId);
    } catch (syncErr) {
      logError({ route: "DELETE /api/production/projects/[id]/crew/[crewId] (budget sync)" }, syncErr);
    }

    await prisma.projectCrew.delete({ where: { id: crewId, projectId: id } });
    // The delete took this line's paid row with it, so their booking may be
    // the only record of their pay again.
    if (existing.crewMemberId) await syncCrewPaySupersession(id, existing.crewMemberId);
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/crew/[crewId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
