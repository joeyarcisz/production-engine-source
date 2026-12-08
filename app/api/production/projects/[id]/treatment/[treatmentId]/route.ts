import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Treatment-level metadata mutations (title, cover fields, status).
 *
 * Slide content updates live one level down at
 * /api/production/projects/[id]/treatment/[treatmentId]/slides/[slotKey].
 *
 * Tenant pre-flight is required before update: bare prisma.treatment.update
 * bypasses the tenant-scoping Prisma extension, so we findFirst the row
 * first to confirm tenant visibility, then update by primary key.
 */
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { z } from "zod";
import { formatZodError } from "@/lib/validations";
import { requireTenant } from "@/lib/tenant-context";
import { TreatmentAgentError } from "@/lib/treatment-agent-contract";
import { lockTreatmentProject, serializeTreatment, treatmentFingerprint, TREATMENT_INCLUDE } from "@/lib/treatment-versions";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(_request: Request, { params }: { params: Promise<{ id: string; treatmentId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  try {
    const { id, treatmentId } = await params;
    const project = await prisma.project.findFirst({ where: { id }, select: { id: true } });
    if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const treatment = await prisma.treatment.findFirst({ where: { id: treatmentId, projectId: id }, include: TREATMENT_INCLUDE });
    if (!treatment) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ treatment: serializeTreatment(treatment) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/treatment/[treatmentId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

const STATUS_VALUES = [
  "DRAFT",
  "SUBMITTED",
  "REVISION_REQUESTED",
  "APPROVED",
  "SUPERSEDED",
] as const;

const patchSchema = z
  .object({
    baseFingerprint: z.string().max(128).optional(),
    title: z.string().min(1).max(200).optional(),
    status: z.enum(STATUS_VALUES).optional(),
    clientName: z.string().max(200).nullable().optional(),
    partnershipCredit: z.string().max(200).nullable().optional(),
    directorName: z.string().max(120).nullable().optional(),
    directorRole: z.string().max(120).nullable().optional(),
    tagline: z.string().max(400).nullable().optional(),
    revisionNotes: z.string().max(8000).nullable().optional(),
  })
  .strict();

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId } = await params;

    const closedRefusal = await refuseIfProjectClosed(id, "edit the treatment");
    if (closedRefusal) return closedRefusal;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }

    const { tenantId } = requireTenant();
    const updated = await prisma.$transaction(async (tx) => {
      await lockTreatmentProject(tx, id, tenantId);
      const existing = await tx.treatment.findFirst({
        where: { id: treatmentId, projectId: id },
        include: TREATMENT_INCLUDE,
      });
      if (!existing) {
        throw new TreatmentAgentError("Not found", 404);
      }
      if (!parsed.data.baseFingerprint || treatmentFingerprint(existing) !== parsed.data.baseFingerprint) {
        throw new TreatmentAgentError("This treatment changed while you were working. Reload the saved version to review it. Your edits have not been applied.", 409);
      }
      if (existing.status !== "DRAFT" && Object.keys(parsed.data).some((key) => key !== "baseFingerprint" && key !== "status" && key !== "revisionNotes")) {
        throw new TreatmentAgentError("Create a new draft version before editing this treatment.", 409);
      }

      const data: Record<string, unknown> = {};
      for (const key of [
        "title",
        "clientName",
        "partnershipCredit",
        "directorName",
        "directorRole",
        "tagline",
        "revisionNotes",
      ] as const) {
        if (key in parsed.data) {
          const value = parsed.data[key];
          if (typeof value === "string") {
            data[key] = value.trim() || (key === "title" ? value.trim() : null);
          } else {
            data[key] = value;
          }
        }
      }

      let supersedeOthers = false;
      if (parsed.data.status && parsed.data.status !== existing.status) {
        data.status = parsed.data.status;
        if (
          parsed.data.status === "SUBMITTED" ||
          parsed.data.status === "APPROVED"
        ) {
          supersedeOthers = true;
        }
        if (parsed.data.status === "SUPERSEDED") {
          data.viewToken = null;
          data.viewTokenExpiresAt = null;
        }
      }

      if (supersedeOthers) {
        await tx.treatment.updateMany({
          where: {
            projectId: id,
            id: { not: treatmentId },
            status: { notIn: ["SUPERSEDED"] },
          },
          data: {
            status: "SUPERSEDED",
            viewToken: null,
            viewTokenExpiresAt: null,
          },
        });
      }
      return tx.treatment.update({
        where: { id: treatmentId },
        data,
        include: TREATMENT_INCLUDE,
      });
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated treatment v${updated.version}`,
        projectId: id,
        metadata: { treatmentId, action: "edit-metadata" },
      });
    } catch (logErr) {
      logError(
        {
          route:
            "PATCH /api/production/projects/[id]/treatment/[treatmentId] logActivity",
        },
        logErr,
      );
    }

    return NextResponse.json({ treatment: serializeTreatment(updated) });
  } catch (error) {
    if (error instanceof TreatmentAgentError) return NextResponse.json({ error: error.message }, { status: error.status });
    logError(
      { route: "PATCH /api/production/projects/[id]/treatment/[treatmentId]" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
