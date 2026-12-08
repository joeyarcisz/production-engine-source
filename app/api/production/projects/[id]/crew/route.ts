import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertProjectTenant, assertRelationTenant, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { requireTenant } from "@/lib/tenant-context";
import { syncProjectCrewToBudgetLine } from "@/lib/project-crew-sync";
import { syncProjectCrewPaymentCost } from "@/lib/crew-payment-cost";
import { projectCrewInputError } from "@/lib/project-crew-input";
import { attachCrewBookings } from "@/lib/project-crew-booking-link";
import { Events } from "@/lib/analytics-events";
import { trackServerEvent } from "@/lib/server-analytics";
import type { CrewBookingStatus } from "@prisma/client";

const CREW_BOOKING_STATUSES = new Set<CrewBookingStatus>([
  "suggested",
  "held",
  "booked",
  "cancelled",
  "paid",
]);

function parseBookingStatus(value: unknown): CrewBookingStatus | null {
  return typeof value === "string" && CREW_BOOKING_STATUSES.has(value as CrewBookingStatus)
    ? (value as CrewBookingStatus)
    : null;
}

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

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const crew = await prisma.projectCrew.findMany({
      where: { projectId: id },
      include: {
        crewMember: {
          select: { id: true, name: true, email: true, phone: true, role: true },
        },
      },
    });

    return NextResponse.json((await attachCrewBookings(id, crew)).map(withCrewRateAliases));
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id } = await params;
    const ownershipError = await assertProjectTenant(id, user.tenantId);
    if (ownershipError) return ownershipError;
    const body = await request.json().catch(() => null);
    const inputError = projectCrewInputError(body, "create");
    if (inputError) return NextResponse.json({ error: inputError }, { status: 400 });
    const bookingStatus = parseBookingStatus(body.bookingStatus);

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedCrewMember = await assertRelationTenant(prisma.crewMember, body.crewMemberId);
    if (deniedCrewMember) return deniedCrewMember;

    const crew = await prisma.projectCrew.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId: id,
        crewMemberId: body.crewMemberId || null,
        name: body.name.trim(),
        role: body.role.trim(),
        // PE seam (C2): payload is donor dollars; rows store integer cents.
        dayRateCents: body.dayRate != null ? Math.round(Number(body.dayRate) * 100) : null,
        kitFeeCents: body.kitFee != null ? Math.round(Number(body.kitFee) * 100) : null,
        notes: body.notes?.trim() || null,
        bookingStatus,
      },
      include: {
        crewMember: {
          select: { id: true, name: true, email: true, phone: true, role: true },
        },
      },
    });

    // Phase 6: auto-sync to a BudgetLineItem if the crew row carries a day rate.
    try {
      await syncProjectCrewToBudgetLine(crew.id);
    } catch (syncErr) {
      logError({ route: "POST /api/production/projects/[id]/crew (budget sync)" }, syncErr);
    }

    // A row can be created already marked paid (importing a wrapped project,
    // or catching up after the fact), so the ledger has to hear about it here
    // too, not only on the later PATCH that never comes.
    try {
      await syncProjectCrewPaymentCost(crew.id);
    } catch (syncErr) {
      logError({ route: "POST /api/production/projects/[id]/crew (payment cost)" }, syncErr);
    }

    // PostHog: production crew assembly signal. fromDirectory=true means
    // they linked to a stored CrewMember; false means a one-off entry. The
    // ratio is a proxy for how much value the crew directory adds.
    trackServerEvent(
      Events.CREW_ADDED_TO_PROJECT,
      { distinctId: user.id, tenantId: user.tenantId },
      {
        projectId: id,
        projectCrewId: crew.id,
        role: crew.role,
        fromDirectory: Boolean(crew.crewMemberId),
        hasDayRate: crew.dayRateCents != null,
        userRole: user.role,
      },
    );

    return NextResponse.json(withCrewRateAliases(crew), { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
