import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { formatZodError } from "@/lib/validations";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

const UpdateSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  summary: z.string().optional(),
  market: z.string().optional(),
  budgetHint: z.number().optional(),
  projectTypeHint: z.string().optional(),
  agency: z.string().nullable().optional(),
  targetStartDate: adminDateInputSchema.nullable().optional(),
  targetEndDate: adminDateInputSchema.nullable().optional(),
});

async function GET_inner(
  _: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const brief = await prisma.brief.findFirst({
      where: { id },
      include: {
        attachments: true,
        bidScenarios: { orderBy: { label: "asc" } },
        scopeSnapshots: {
          where: { supersededById: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            assumptions: { orderBy: { sortOrder: "asc" } },
            exclusions: { orderBy: { sortOrder: "asc" } },
            risks: true,
            deliverableMatrix: true,
          },
        },
        contact: true,
        project: true,
      },
    });
    if (!brief) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(brief);
  } catch (error) {
    logError({ route: "GET /api/scope-engine/briefs/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const closedRefusal = await refuseIfBriefProjectClosed(id, "edit its brief");
    if (closedRefusal) return closedRefusal;

    const body = UpdateSchema.parse(await request.json());
    const { targetStartDate, targetEndDate, budgetHint, ...rest } = body;
    const data = {
      ...rest,
      // PE seam: payload is donor dollars; convert to integer cents once at the write.
      ...(budgetHint !== undefined
        ? { budgetHintCents: Math.round(budgetHint * 100) }
        : {}),
      ...(targetStartDate !== undefined
        ? { targetStartDate: targetStartDate ? new Date(targetStartDate) : null }
        : {}),
      ...(targetEndDate !== undefined
        ? { targetEndDate: targetEndDate ? new Date(targetEndDate) : null }
        : {}),
    };
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.brief.findFirst({ where: { id } });
      if (!current) return null;
      const changed = Object.entries(data).some(([field, value]) => {
        const previous = current[field as keyof typeof data];
        return previous instanceof Date && value instanceof Date
          ? previous.getTime() !== value.getTime()
          : previous !== value;
      });
      return tx.brief.update({
        where: { id },
        data: { ...data, ...(changed ? { inputsChangedAt: new Date() } : {}) },
      });
    });
    if (!updated) return NextResponse.json({ error: "Not found" }, { status: 404 });
    try {
      await logActivity({
        type: "updated",
        description: "Updated brief",
        metadata: { action: "edit" },
        ...(updated.opportunityId ? { opportunityId: updated.opportunityId } : {}),
        ...(updated.projectId ? { projectId: updated.projectId } : {}),
      });
    } catch (logErr) {
      logError({ route: "PATCH /api/scope-engine/briefs/[id] logActivity" }, logErr);
    }
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 }
      );
    }
    logError({ route: "PATCH /api/scope-engine/briefs/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const closedRefusal = await refuseIfBriefProjectClosed(id, "archive its brief");
    if (closedRefusal) return closedRefusal;

    await prisma.brief.update({ where: { id }, data: { status: "archived" } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/scope-engine/briefs/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
