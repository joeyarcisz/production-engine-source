import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { assertRelationTenant, authorizeRequest, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { Events } from "@/lib/analytics-events";
import { trackServerEvent } from "@/lib/server-analytics";
import { projectCreateSchema, formatZodError, normalizeAdminDateInput } from "@/lib/validations";
import { ProjectContactNotFoundError } from "@/lib/project-contact-entry";
import { projectDonorShape } from "@/lib/project-donor-shape";
import { ProjectStatus, type Prisma } from "@prisma/client";
import { PlanLimitError } from "@/lib/billing/plan-tiers";
import { createProject } from "@/lib/services/projects";
import { ServiceError } from "@/lib/services/common";

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const statusRaw = searchParams.get("status");

    const where: Prisma.ProjectWhereInput = {};
    if (statusRaw) {
      const parsedStatus = z.nativeEnum(ProjectStatus).safeParse(statusRaw);
      if (!parsedStatus.success) {
        return NextResponse.json(
          { error: `Invalid status filter: ${formatZodError(parsedStatus.error)}` },
          { status: 400 },
        );
      }
      where.status = parsedStatus.data;
    } else {
      // Soft-delete convergence: visibility now lives on deletedAt, not status.
      where.deletedAt = null;
    }

    const projects = await prisma.project.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: {
        _count: {
          select: {
            callSheets: true,
            shotLists: true,
            scheduleDays: true,
            projectCrew: true,
          },
        },
      },
    });

    // PE seam: donor title/budget dollars re-exposed at the boundary.
    return NextResponse.json(projects.map(projectDonorShape));
  } catch (error) {
    logError({ route: "GET /api/production/projects" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const parsed = projectCreateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;

    if (!body.title || !body.title.trim()) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    // The linked contact is a client-supplied RELATION FK: check it in this
    // workspace before anything else runs. The service checks it again.
    const deniedContact = await assertRelationTenant(prisma.contact, body.contactId);
    if (deniedContact) return deniedContact;

    // The shared write path (lib/services/projects.ts): the contact tenant
    // check and entry paths, the Unassigned client, the plan's project limit,
    // the board, the activity rows and the webhook.
    const project = await createProject({
      tenantId: user.tenantId,
      contact: {
        contactId: body.contactId,
        contactPersonId: body.contactPersonId,
        newContact: body.newContact
          ? {
              name: body.newContact.name,
              company: body.newContact.company ?? null,
              email: body.newContact.email ?? null,
              phone: body.newContact.phone ?? null,
            }
          : null,
      },
      fields: {
        // PE seam: donor Project.title is Project.name here (module 3).
        name: body.title.trim(),
        clientName: body.clientName?.trim() || null,
        status: body.status ?? ProjectStatus.pre_production,
        projectType: body.projectType?.trim() || null,
        description: body.description?.trim() || null,
        startDate: normalizeAdminDateInput(body.startDate ?? null),
        endDate: normalizeAdminDateInput(body.endDate ?? null),
        // PE seam (C2): payload is donor dollars; rows store integer cents.
        budgetLowCents: body.budgetLow != null ? Math.round(body.budgetLow * 100) : null,
        budgetHighCents: body.budgetHigh != null ? Math.round(body.budgetHigh * 100) : null,
        notes: body.notes?.trim() || null,
        director: body.director?.trim() || null,
        producer: body.producer?.trim() || null,
        poNumber: body.poNumber?.trim() || null,
        deliverableNotes: body.deliverableNotes?.trim() || null,
        shootLocation: body.shootLocation?.trim() || null,
        agency: body.agency?.trim() || null,
      },
      source: "new_project",
    });

    trackServerEvent(
      Events.PROJECT_CREATED,
      {
        distinctId: user.id,
        tenantId: user.tenantId,
      },
      {
        projectId: project.id,
        projectStatus: project.status,
        userRole: user.role,
      },
    );

    return NextResponse.json(projectDonorShape(project), { status: 201 });
  } catch (error) {
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof ProjectContactNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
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
    logError({ route: "POST /api/production/projects" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
