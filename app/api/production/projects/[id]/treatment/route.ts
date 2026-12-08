import { withTenantRoute } from "@/lib/route-tenant";
/** Active saved treatment and blank/clone draft creation. */
import { NextResponse } from "next/server";
import { authorizeRequest, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { TreatmentAgentError } from "@/lib/treatment-agent-contract";
import { readTreatmentBody } from "@/lib/treatment-assets";
import { createTreatmentVersion, serializeTreatment, TREATMENT_INCLUDE } from "@/lib/treatment-versions";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const createSchema = z.object({
  requestId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  clientName: z.string().trim().max(200).nullable().optional(),
  baseTreatmentId: z.string().min(1).max(120).optional(),
  baseFingerprint: z.string().min(1).max(128).optional(),
}).strict().refine((value) => Boolean(value.baseTreatmentId) === Boolean(value.baseFingerprint), { message: "Reload the version before cloning it." });

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const project = await prisma.project.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const treatment = await prisma.treatment.findFirst({
      where: {
        projectId: id,
        supersededByTreatmentId: null,
        status: { not: "SUPERSEDED" },
      },
      include: TREATMENT_INCLUDE,
      orderBy: { version: "desc" },
    });

    const versions = await prisma.treatment.findMany({
      where: { projectId: id },
      orderBy: { version: "desc" },
      select: {
        id: true, version: true, title: true, status: true,
        createdAt: true, updatedAt: true, createdBy: true,
        files: {
          orderBy: { createdAt: "asc" },
          select: { id: true, fileName: true, fileUrl: true, fileType: true, fileSize: true },
        },
      },
    });

    return NextResponse.json({ treatment: treatment ? serializeTreatment(treatment) : null, versions });
  } catch (error) {
    logError(
      { route: "GET /api/production/projects/[id]/treatment" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;

    const closedRefusal = await refuseIfProjectClosed(id, "start a treatment draft");
    if (closedRefusal) return closedRefusal;

    let body: unknown;
    try {
      const bytes = await readTreatmentBody(request, 16_000);
      body = bytes.length ? JSON.parse(new TextDecoder().decode(bytes)) : {};
    } catch (error) {
      if (error instanceof TreatmentAgentError) throw error;
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((issue) => issue.message).join(" ") }, { status: 400 });
    const created = await createTreatmentVersion({
      ...parsed.data, projectId: id, createdBy: auth.name || auth.email,
      requestId: parsed.data.requestId ?? randomUUID(),
    });

    try {
      await logActivity({
        type: "created",
        description: `Started treatment v${created?.version ?? "?"}`,
        projectId: id,
        metadata: { treatmentId: created?.id, action: "start" },
      });
    } catch (logErr) {
      logError(
        { route: "POST /api/production/projects/[id]/treatment logActivity" },
        logErr,
      );
    }

    return NextResponse.json({ treatment: created }, { status: 201 });
  } catch (error) {
    if (error instanceof TreatmentAgentError) return NextResponse.json({ error: error.message }, { status: error.status });
    logError(
      { route: "POST /api/production/projects/[id]/treatment" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
