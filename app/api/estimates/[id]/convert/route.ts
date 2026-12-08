import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { enqueueWebhookEvent, formatUsd, projectCreatedEvent } from "@/lib/webhooks";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { stripScenarioLabel } from "@/lib/scenario-options";
import { statusToPhase } from "@/lib/project-phase";
import {
  resolveBriefProjectIdForEstimate,
  seedProjectBudgetFromEstimate,
} from "@/lib/estimate-budget";
import { assertActiveProjectAvailable } from "@/lib/billing/capacity";
import { PlanLimitError } from "@/lib/billing/plan-tiers";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id } = await params;

    const estimate = await prisma.estimate.findFirst({
      where: { id },
      include: {
        contact: { select: { id: true, name: true, company: true } },
      },
    });

    if (!estimate) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }

    if (estimate.projectId) {
      return NextResponse.json({ error: "Estimate already linked to a project" }, { status: 400 });
    }

    // Pull the estimate's line items so acceptance can seed the project budget.
    const lineItems = await prisma.estimateLineItem.findMany({
      where: { estimateId: id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });

    const result = await prisma.$transaction(async (tx) => {
      // If this estimate's brief was already promoted to a project, attach the
      // estimate to THAT project instead of forking a second, money-only
      // record. (Estimates generated after promotion are the common case and
      // were silently creating duplicate projects.) Standalone estimates with
      // no brief project still create a fresh project.
      const existingProjectId = await resolveBriefProjectIdForEstimate(tx, id);
      if (!existingProjectId) {
        await assertActiveProjectAvailable(user.tenantId, tx);
      }

      const project = existingProjectId
        ? await tx.project.findFirstOrThrow({ where: { id: existingProjectId } })
        : await tx.project.create({
            data: {
              tenantId: user.tenantId,
              // Scenario A/B/C labeling is internal and must never become a
              // project title. Scenario estimates are stored as
              // "<campaign>: Scenario B".
              name: stripScenarioLabel(estimate.title),
              // PE seam: Project.clientId is NOT NULL (Client-FK Migration B);
              // the project inherits the estimate's client. The donor carried a
              // denormalized clientName string instead of a client FK.
              clientId: estimate.clientId,
              clientName: estimate.contact?.company || estimate.contact?.name || null,
              contactId: estimate.contactId,
              status: "pre_production",
              phase: statusToPhase("pre_production"),
              budgetLowCents: estimate.totalCents,
              budgetHighCents: estimate.totalCents,
              // The shoot window the estimate priced is the project's dates,
              // or the new project never reaches the calendar.
              startDate: estimate.shootStartDate,
              endDate: estimate.shootEndDate,
            },
          });
      if (!existingProjectId) {
        await enqueueWebhookEvent(
          "project_created",
          projectCreatedEvent({ projectId: project.id, name: project.name, clientName: project.clientName, source: "estimate_converted" }),
          tx,
        );
      }

      // Same event the client portal emits on approval, so a listener for
      // accepted estimates hears the producer-side award too.
      const clientLabel = estimate.contact?.company || estimate.contact?.name || null;
      await enqueueWebhookEvent(
        "estimate_accepted",
        {
          summary: `${clientLabel ?? "A client"} accepted estimate ${estimate.estimateNumber ?? estimate.title}: ${formatUsd(estimate.totalCents)}`,
          data: {
            estimateId: estimate.id,
            estimateNumber: estimate.estimateNumber,
            title: estimate.title,
            totalCents: estimate.totalCents,
            clientName: clientLabel,
            projectId: project.id,
            projectCreated: !existingProjectId,
            message: null,
          },
        },
        tx,
      );

      const updatedEstimate = await tx.estimate.update({
        where: { id },
        data: {
          projectId: project.id,
          status: "ACCEPTED",
        },
      });

      // The accepted estimate becomes the project's contracted budget.
      await seedProjectBudgetFromEstimate(tx, {
        tenantId: project.tenantId,
        projectId: project.id,
        estimate,
        lineItems,
      });

      return { estimate: updatedEstimate, project, attached: Boolean(existingProjectId) };
    });

    await logActivity({
      type: "note",
      description: `Converted estimate ${estimate.estimateNumber ?? ""} to project ${result.project.name}`,
      contactId: estimate.contactId ?? undefined,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof PlanLimitError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    logError({ route: "POST /api/estimates/[id]/convert" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
