import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { assertRelationTenant, authorizeRequest, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { projectWriteSchema, formatZodError, normalizeAdminDateInput } from "@/lib/validations";
import { projectDonorShape } from "@/lib/project-donor-shape";
import { directorPersonSelect, updateProject } from "@/lib/services/projects";
import { ServiceError } from "@/lib/services/common";
import { PlanLimitError } from "@/lib/billing/plan-tiers";


async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    // Project is tenant-scoped, but findUnique-by-id bypasses the scoping
    // injection in lib/prisma.ts. Archived rows are filtered out so
    // soft-deleted projects don't surface in producer/client tooling.
    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
      include: {
        contact: { select: { id: true, name: true, company: true, email: true, phone: true, billingStreet: true, billingCity: true, billingState: true, billingZip: true } },
        directorPerson: { select: directorPersonSelect },
        callSheets: {
          orderBy: { shootDate: "desc" },
          include: {
            _count: { select: { crewCalls: true } },
            crewCalls: { select: { crewMemberId: true } },
          },
        },
        shotLists: {
          orderBy: { createdAt: "desc" },
          include: { _count: { select: { shots: true } } },
        },
        scheduleDays: {
          orderBy: { date: "asc" },
          include: {
            _count: {
              select: { crewAssignments: true, equipmentAssignments: true },
            },
          },
        },
        projectCrew: {
          include: {
            crewMember: {
              select: { id: true, name: true, email: true, phone: true, role: true },
            },
          },
        },
        projectEquipments: true,
        // PE seam: donor relation `estimates` is `estimatesLinked` here
        // (module 2 spine); re-keyed to the donor name at the boundary.
        estimatesLinked: {
          where: { status: "ACCEPTED" },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            estimateNumber: true,
            title: true,
            totalCents: true,
            shootDays: true,
            lineItems: {
              orderBy: { sortOrder: "asc" },
              select: {
                name: true,
                lineTotalCents: true,
                quantity: true,
                days: true,
                catalogItemId: true,
              },
            },
          },
        },
      },
    });

    if (!project) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // PE seam (C2): rows carry integer cents; payload stays donor dollars,
    // and the projectCrew day/kit rates get their donor dollar aliases.
    const { estimatesLinked, projectCrew, projectEquipments, ...rest } = project;
    return NextResponse.json({
      ...projectDonorShape(rest),
      projectCrew: projectCrew.map((pc) => ({
        ...pc,
        dayRate: pc.dayRateCents != null ? pc.dayRateCents / 100 : null,
        kitFee: pc.kitFeeCents != null ? pc.kitFeeCents / 100 : null,
      })),
      projectEquipment: projectEquipments.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        dailyRateCents: item.dailyRateCents,
        quantity: item.quantity,
        notes: item.notes,
      })),
      estimates: estimatesLinked.map((estimate) => ({
        id: estimate.id,
        estimateNumber: estimate.estimateNumber,
        title: estimate.title,
        total: estimate.totalCents / 100,
        shootDays: estimate.shootDays,
        lineItems: estimate.lineItems.map((li) => ({
          name: li.name,
          lineTotal: li.lineTotalCents / 100,
          quantity: li.quantity,
          days: li.days,
          catalogItemId: li.catalogItemId,
        })),
      })),
    });
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const rawBody = await request.json();
    // `acknowledgedRisks` is kept on the activity row; pull it
    // out before parse so the schema's strict-ish refine doesn't get a
    // surprise field.
    const rawAcknowledged = Array.isArray(rawBody?.acknowledgedRisks)
      ? rawBody.acknowledgedRisks
      : [];
    const parsed = projectWriteSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;

    // The shared write path (lib/services/projects.ts): the project must
    // exist and not be archived (producers un-archive first), phase guidance
    // rides along with a phase move, and the activity row is written. The
    // columns are built here, once the project is known to exist.
    const { project, phaseGate } = await updateProject({
      projectId: id,
      acknowledgedRisks: rawAcknowledged,
      buildData: async () => {
        const directorPerson =
          body.directorPersonId
            ? await prisma.person.findFirst({
                where: { id: body.directorPersonId, deletedAt: null },
                select: { id: true, displayName: true },
              })
            : null;
        if (body.directorPersonId && !directorPerson) {
          throw new ServiceError("invalid", 400, "Director person not found");
        }

        // The linked contact is a client-supplied RELATION FK: check it in
        // this workspace before it reaches the write, after the director
        // check as before the service extraction.
        const deniedContact = await assertRelationTenant(prisma.contact, body.contactId || null);
        if (deniedContact) throw new ServiceError("not_found", 404, "Not found");

        const data: Record<string, unknown> = {};
        // PE seam: donor Project.title is Project.name here (module 3).
        if (body.title !== undefined) data.name = body.title.trim();
        if (body.clientName !== undefined) data.clientName = body.clientName?.trim() || null;
        if (body.clientLogoUrl !== undefined) data.clientLogoUrl = body.clientLogoUrl || null;
        if (body.contactId !== undefined) data.contactId = body.contactId || null;
        if (body.status !== undefined) data.status = body.status;
        if (body.projectType !== undefined) data.projectType = body.projectType?.trim() || null;
        if (body.description !== undefined) data.description = body.description?.trim() || null;
        if (body.startDate !== undefined) data.startDate = normalizeAdminDateInput(body.startDate ?? null);
        if (body.endDate !== undefined) data.endDate = normalizeAdminDateInput(body.endDate ?? null);
        // PE seam (C2): payload is donor dollars; rows store integer cents.
        if (body.budgetLow !== undefined)
          data.budgetLowCents = body.budgetLow != null ? Math.round(body.budgetLow * 100) : null;
        if (body.budgetHigh !== undefined)
          data.budgetHighCents = body.budgetHigh != null ? Math.round(body.budgetHigh * 100) : null;
        if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
        if (body.director !== undefined) data.director = body.director?.trim() || null;
        if (body.directorPersonId !== undefined) {
          data.directorPersonId = directorPerson?.id ?? null;
          if (directorPerson && (body.director === undefined || !body.director?.trim())) {
            data.director = directorPerson.displayName;
          }
        }
        if (body.producer !== undefined) data.producer = body.producer?.trim() || null;
        if (body.poNumber !== undefined) data.poNumber = body.poNumber?.trim() || null;
        if (body.deliverableNotes !== undefined) data.deliverableNotes = body.deliverableNotes?.trim() || null;
        if (body.shootLocation !== undefined) data.shootLocation = body.shootLocation?.trim() || null;
        if (body.agency !== undefined) data.agency = body.agency?.trim() || null;
        if (body.phase !== undefined) data.phase = body.phase;
        if (body.color !== undefined) data.color = body.color || null;
        return data;
      },
    });

    // Phase advancement no longer auto-seeds generic critical tasks.
    // Per AP autonomy doctrine (`feedback_ap_autonomy_doctrine_test.md`):
    // "Auto-create task for any known gap -> SUGGEST (do not ship)."
    // The earlier seed was a template list (permits, COI, releases, call
    // sheet locks) that wasn't grounded in this project's state and read
    // to producers as checklist theater rather than real work.
    // If a future producer-action loop genuinely surfaces a specific gap
    // (e.g. "this exact shoot date has no COI"), wire it through the
    // gated proposal flow, not a phase-trigger seeder.

    return NextResponse.json({
      ...projectDonorShape(project),
      phaseGate: phaseGate ?? undefined,
    });
  } catch (error) {
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof PlanLimitError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/production/projects/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    const existing = await prisma.project.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Soft-delete only. Lifecycle status remains as-is so the project can
    // be restored later without losing its prior state. The visibility flag
    // (deletedAt) is what removes it from default-active lists.
    await prisma.project.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    // Capture the activity id and round-trip it as undoToken so the matching
    // Undo can prune *this exact* entry. Without the token, the restore
    // route falls back to a most-recent-match lookup which races with
    // concurrent delete tabs on the same project.
    let undoToken: string | undefined;
    try {
      const activity = await logActivity({
        type: "updated",
        description: `Deleted project: ${existing.name}`,
        projectId: id,
        metadata: {
          action: "delete",
          title: existing.name,
          clientName: existing.clientName,
        },
      });
      undoToken = activity.id;
    } catch (activityError) {
      logError({ route: "DELETE /api/production/projects/[id] (activity)" }, activityError);
    }

    return NextResponse.json({ success: true, undoToken });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
