import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import {
  CINEMATOGRAPHY_PLAN_INCLUDE,
  createPlanVersion,
  serializeCinematographyPlan,
} from "@/lib/cinematography-plans";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

const STATUS_VALUES = new Set(["draft", "revised", "approved"]);
const AUDIENCE_VALUES = new Set(["internal", "client_safe"]);
type RouteContext = { params: Promise<{ id: string; planId: string }> };
type Access =
  | { ok: false; response: NextResponse }
  | {
      ok: true;
      auth: Exclude<Awaited<ReturnType<typeof requireAdminUser>>, NextResponse>;
      projectId: string;
      planId: string;
      plan: Awaited<ReturnType<typeof prisma.cinematographyPlan.findFirstOrThrow>> & {
        versions: Array<{ id: string; version: number; content: Prisma.JsonValue }>;
      };
    };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function authorize(context: RouteContext): Promise<Access> {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return { ok: false, response: auth };
  const { id: projectId, planId } = await context.params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return { ok: false, response: denied };
  const plan = await prisma.cinematographyPlan.findFirst({
    where: { id: planId, tenantId: auth.tenantId, projectId },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  return plan
    ? { ok: true, auth, projectId, planId, plan }
    : {
        ok: false,
        response: NextResponse.json({ error: "Plan not found" }, { status: 404 }),
      };
}

async function GETInner(_request: Request, context: RouteContext) {
  const access = await authorize(context);
  if (!access.ok) return access.response;
  const plan = await prisma.cinematographyPlan.findFirstOrThrow({
    where: {
      id: access.planId,
      tenantId: access.auth.tenantId,
      projectId: access.projectId,
    },
    include: CINEMATOGRAPHY_PLAN_INCLUDE,
  });
  return NextResponse.json({ plan: serializeCinematographyPlan(plan) });
}

async function PATCHInner(request: Request, context: RouteContext) {
  const access = await authorize(context);
  if (!access.ok) return access.response;

  try {
    const body = await request.json().catch(() => ({}));
    const currentVersion = access.plan.versions[0];
    const current = asRecord(currentVersion?.content);
    const next: Record<string, unknown> = { ...current };

    if (typeof body.status === "string" && STATUS_VALUES.has(body.status)) {
      next.status = body.status;
    }
    if (typeof body.audience === "string" && AUDIENCE_VALUES.has(body.audience)) {
      next.audience = body.audience;
    }
    if (typeof body.needsDpConfirmation === "boolean") {
      next.needsDpConfirmation = body.needsDpConfirmation;
    }
    if (typeof body.includedInProductionBook === "boolean") {
      next.includedInProductionBook = body.includedInProductionBook;
    }

    const hasSectionEdit =
      typeof body.look === "string" ||
      typeof body.cameraAndLensing === "string" ||
      typeof body.lighting === "string";

    if (hasSectionEdit) {
      next.look = typeof body.look === "string" ? body.look : current.look ?? "";
      next.cameraAndLensing =
        typeof body.cameraAndLensing === "string"
          ? body.cameraAndLensing
          : current.cameraAndLensing ?? "";
      next.lighting =
        typeof body.lighting === "string" ? body.lighting : current.lighting ?? "";
      next.status = "revised";
      next.title = `Cinematography Plan v${(currentVersion?.version ?? 0) + 1}`;
      next.createdById = access.auth.id;
      await createPlanVersion(access.auth.tenantId, access.planId, next);
    } else if (currentVersion) {
      await prisma.cinematographyPlanVersion.update({
        where: { id: currentVersion.id },
        data: { content: next as Prisma.InputJsonValue },
      });
    } else {
      next.title = "Cinematography Plan v1";
      next.look = "";
      next.cameraAndLensing = "";
      next.lighting = "";
      next.rawOutput = "";
      await createPlanVersion(access.auth.tenantId, access.planId, next);
    }

    const status = next.status === "draft" ? "DRAFT" : "ACTIVE";
    const updated = await prisma.cinematographyPlan.update({
      where: { id: access.planId },
      data: { status },
      include: CINEMATOGRAPHY_PLAN_INCLUDE,
    });
    return NextResponse.json({ plan: serializeCinematographyPlan(updated) });
  } catch (error) {
    logError(
      { route: "PATCH /api/production/projects/[id]/cinematography/plans/[planId]" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETEInner(_request: Request, context: RouteContext) {
  const access = await authorize(context);
  if (!access.ok) return access.response;
  try {
    await prisma.cinematographyPlan.delete({ where: { id: access.planId } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError(
      { route: "DELETE /api/production/projects/[id]/cinematography/plans/[planId]" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
