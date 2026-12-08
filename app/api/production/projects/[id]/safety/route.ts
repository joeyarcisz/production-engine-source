// GLM Admin clone (module 3, wave 4B): donor
// app/api/production/projects/[id]/safety/route.ts verbatim behind the
// withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const plan = await prisma.safetyPlan.findFirst({
      where: { projectId: id },
      include: {
        risks: { orderBy: { sortOrder: "asc" } },
        equipment: { orderBy: { createdAt: "asc" } },
        certifications: {
          include: { crewMember: { select: { id: true, name: true } } },
          orderBy: { createdAt: "asc" },
        },
        files: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!plan) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(plan);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/safety" }, error);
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

    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const existing = await prisma.safetyPlan.findFirst({ where: { projectId: id } });
    if (existing) {
      return NextResponse.json({ error: "Safety plan already exists" }, { status: 409 });
    }

    const body = await request.json().catch(() => ({}));

    const plan = await prisma.safetyPlan.create({
      data: {
        // tenantId stamped from the scoped parent row (PE seam; donor create
        // had no tenant column).
        tenantId: project.tenantId,
        projectId: id,
        hospitalName: body.hospitalName?.trim() || null,
        hospitalAddress: body.hospitalAddress?.trim() || null,
        hospitalPhone: body.hospitalPhone?.trim() || null,
        hospitalDistance: body.hospitalDistance?.trim() || null,
        evacuationPlan: body.evacuationPlan?.trim() || null,
        emergencyContacts: body.emergencyContacts ?? null,
        insuranceNotes: body.insuranceNotes?.trim() || null,
        briefingDocument: body.briefingDocument?.trim() || null,
        notes: body.notes?.trim() || null,
      },
      include: {
        risks: { orderBy: { sortOrder: "asc" } },
        equipment: { orderBy: { createdAt: "asc" } },
        certifications: {
          include: { crewMember: { select: { id: true, name: true } } },
          orderBy: { createdAt: "asc" },
        },
        files: { orderBy: { createdAt: "asc" } },
      },
    });

    return NextResponse.json(plan, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/safety" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    const existing = await prisma.safetyPlan.findFirst({ where: { projectId: id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.hospitalName !== undefined) data.hospitalName = body.hospitalName?.trim() || null;
    if (body.hospitalAddress !== undefined) data.hospitalAddress = body.hospitalAddress?.trim() || null;
    if (body.hospitalPhone !== undefined) data.hospitalPhone = body.hospitalPhone?.trim() || null;
    if (body.hospitalDistance !== undefined) data.hospitalDistance = body.hospitalDistance?.trim() || null;
    if (body.evacuationPlan !== undefined) data.evacuationPlan = body.evacuationPlan?.trim() || null;
    if (body.emergencyContacts !== undefined) data.emergencyContacts = body.emergencyContacts;
    if (body.insuranceNotes !== undefined) data.insuranceNotes = body.insuranceNotes?.trim() || null;
    if (body.briefingDocument !== undefined) data.briefingDocument = body.briefingDocument?.trim() || null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;

    // PE seam: donor updated where:{projectId}; the twin updates by the
    // scoped-verified row id (findFirst above already pinned the tenant).
    const plan = await prisma.safetyPlan.update({
      where: { id: existing.id },
      data,
      include: {
        risks: { orderBy: { sortOrder: "asc" } },
        equipment: { orderBy: { createdAt: "asc" } },
        certifications: {
          include: { crewMember: { select: { id: true, name: true } } },
          orderBy: { createdAt: "asc" },
        },
        files: { orderBy: { createdAt: "asc" } },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated safety plan",
        metadata: { action: "safety_update" },
        projectId: id,
      });
    } catch (logErr) {
      logError({ route: "PATCH /api/production/projects/[id]/safety logActivity" }, logErr);
    }

    return NextResponse.json(plan);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/safety" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
export const PATCH = withTenantRoute(PATCH_inner);
