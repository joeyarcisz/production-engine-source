// GLM Admin clone (module 3, wave 4B): donor safety/certifications route
// verbatim behind the withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const plan = await prisma.safetyPlan.findFirst({ where: { projectId: id } });
    if (!plan) {
      return NextResponse.json({ error: "Safety plan not found" }, { status: 404 });
    }

    const certifications = await prisma.safetyCertification.findMany({
      where: { safetyPlanId: plan.id },
      include: { crewMember: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(certifications);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/safety/certifications" }, error);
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

    if (!body.personName || !body.certType) {
      return NextResponse.json(
        { error: "personName and certType are required" },
        { status: 400 }
      );
    }

    const plan = await prisma.safetyPlan.findFirst({ where: { projectId: id } });
    if (!plan) {
      return NextResponse.json({ error: "Safety plan not found" }, { status: 404 });
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedCrewMember = await assertRelationTenant(prisma.crewMember, body.crewMemberId);
    if (deniedCrewMember) return deniedCrewMember;

    const cert = await prisma.safetyCertification.create({
      data: {
        // tenantId stamped from the scoped parent row (PE seam).
        tenantId: plan.tenantId,
        safetyPlanId: plan.id,
        crewMemberId: body.crewMemberId || null,
        personName: body.personName.trim(),
        certType: body.certType.trim(),
        certNumber: body.certNumber?.trim() || null,
        expirationDate: body.expirationDate ? new Date(body.expirationDate) : null,
        fileUrl: body.fileUrl || null,
      },
      include: { crewMember: { select: { id: true, name: true } } },
    });

    return NextResponse.json(cert, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/safety/certifications" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
