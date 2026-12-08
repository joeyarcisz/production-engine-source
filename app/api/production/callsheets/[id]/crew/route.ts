import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const crewCalls = await prisma.crewCall.findMany({
      where: { callSheetId: id },
      include: {
        crewMember: {
          select: { id: true, name: true, email: true, phone: true },
        },
      },
    });

    return NextResponse.json(crewCalls);
  } catch (error) {
    logError({ route: "GET /api/production/callsheets/[id]/crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    const callSheet = await prisma.callSheet.findFirst({ where: { id } });
    if (!callSheet) {
      return NextResponse.json({ error: "Call sheet not found" }, { status: 404 });
    }

    const closedError = await refuseIfProjectClosed(callSheet.projectId, "add crew to this call sheet");
    if (closedError) return closedError;

    const entries = Array.isArray(body) ? body : [body];

    for (const entry of entries) {
      if (!entry.name || typeof entry.name !== "string" || !entry.name.trim()) {
        return NextResponse.json({ error: "Name is required for all entries" }, { status: 400 });
      }
      if (!entry.role || typeof entry.role !== "string" || !entry.role.trim()) {
        return NextResponse.json({ error: "Role is required for all entries" }, { status: 400 });
      }
      if (!entry.callTime || typeof entry.callTime !== "string") {
        return NextResponse.json({ error: "Call time is required for all entries" }, { status: 400 });
      }
      const deniedRelation = await assertRelationTenant(prisma.crewMember, entry.crewMemberId || null);
      if (deniedRelation) return deniedRelation;
    }

    if (entries.length === 1) {
      const entry = entries[0];
      const crewCall = await prisma.crewCall.create({
        data: {
          tenantId: requireTenant().tenantId,
          callSheetId: id,
          crewMemberId: entry.crewMemberId || null,
          name: entry.name.trim(),
          role: entry.role.trim(),
          callTime: entry.callTime.trim(),
          notes: entry.notes?.trim() || null,
        },
      });
      return NextResponse.json(crewCall, { status: 201 });
    }

    const crewCalls = await prisma.$transaction(
      entries.map((entry) =>
        prisma.crewCall.create({
          data: {
            tenantId: requireTenant().tenantId,
            callSheetId: id,
            crewMemberId: entry.crewMemberId || null,
            name: entry.name.trim(),
            role: entry.role.trim(),
            callTime: entry.callTime.trim(),
            notes: entry.notes?.trim() || null,
          },
        })
      )
    );

    return NextResponse.json(crewCalls, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
