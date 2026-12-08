import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { enqueueWebhookEvent, projectCreatedEvent } from "@/lib/webhooks";
import { emitDeliverableCreated } from "@/lib/api-v1/webhook-payloads";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { isClosedProject, statusToPhase } from "@/lib/project-phase";
import type { DeliverableMatrixRow } from "@/lib/scope-engine-types";
import { buildProjectRiskSeeds } from "@/lib/project-engine/promote-handoff";
import { seedProjectBudgetFromEstimate } from "@/lib/estimate-budget";
import { projectBookHref, projectCommandHref } from "@/lib/project-engine/project-href";
import { assertActiveProjectAvailable } from "@/lib/billing/capacity";
import { PlanLimitError } from "@/lib/billing/plan-tiers";

async function POST_inner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  const { id } = await params;

  try {
    const brief = await prisma.brief.findFirst({
      where: { id },
      include: {
        contact: true,
        scopeSnapshots: {
          where: { supersededById: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            assumptions: { orderBy: { sortOrder: "asc" } },
            exclusions: { orderBy: { sortOrder: "asc" } },
            risks: true,
            deliverableMatrix: true,
            estimate: {
              include: {
                lineItems: true,
              },
            },
          },
        },
        bidScenarios: {
          include: { estimate: true },
          orderBy: { label: "asc" },
        },
      },
    });
    if (!brief)
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (brief.projectId) {
      // A linked project already exists. If it is still active, this is a
      // genuine double-submit: reject, but hand back the canonical href so the
      // caller can still route there. A closed job is still that job, not a
      // broken link, so it rejects the same way and routes to its Book, the
      // page that renders it read-only. If the linked project was deleted (a
      // stale, broken link), fall through and re-create to repair the handoff.
      const linked = await prisma.project.findFirst({
        where: { id: brief.projectId, tenantId: user.tenantId },
        select: { id: true, deletedAt: true, phase: true },
      });
      if (linked && (linked.deletedAt === null || isClosedProject(linked))) {
        return NextResponse.json(
          {
            error: "Already promoted",
            projectId: brief.projectId,
            href: isClosedProject(linked)
              ? projectBookHref(brief.projectId)
              : projectCommandHref(brief.projectId),
          },
          { status: 409 },
        );
      }
    }

    const snap = brief.scopeSnapshots[0];
    if (!snap)
      return NextResponse.json(
        { error: "No scope snapshot yet" },
        { status: 400 },
      );

    const scenarioTotals = brief.bidScenarios
      .map((bs) => bs.totalCents || bs.estimate?.totalCents || 0)
      .filter((n) => n > 0)
      .sort((a, b) => a - b);

    let budgetLow: number | null = null;
    let budgetHigh: number | null = null;
    if (scenarioTotals.length > 0) {
      budgetLow = scenarioTotals[0];
      budgetHigh = scenarioTotals[scenarioTotals.length - 1];
    } else if (snap.estimate?.totalCents && snap.estimate.totalCents > 0) {
      budgetLow = snap.estimate.totalCents;
      budgetHigh = snap.estimate.totalCents;
    } else if (brief.budgetHintCents && brief.budgetHintCents > 0) {
      budgetLow = brief.budgetHintCents;
      budgetHigh = brief.budgetHintCents;
    }

    const deliverableRows = (snap.deliverableMatrix[0]?.rows ??
      []) as unknown as DeliverableMatrixRow[];
    const deliverableNotes = deliverableRows.length
      ? deliverableRows
          .map(
            (r) =>
              `• ${r.platform} · ${r.aspect} · ${r.runtime} · ${r.language} · ${r.versions}v${r.legalCopy ? ` (${r.legalCopy})` : ""}`,
          )
          .join("\n")
      : null;

    const noteSections: string[] = ["Created from Scope Engine brief."];
    if (snap.assumptions.length > 0) {
      noteSections.push(
        `Assumptions:\n${snap.assumptions.map((a) => `• ${a.text}`).join("\n")}`,
      );
    }
    if (snap.exclusions.length > 0) {
      noteSections.push(
        `Exclusions:\n${snap.exclusions.map((e) => `• ${e.text}`).join("\n")}`,
      );
    }
    if (snap.risks.length > 0) {
      noteSections.push(
        `Risks:\n${snap.risks.map((r) => `• [${r.severity}] ${r.text}${r.mitigation ? `: mitigation: ${r.mitigation}` : ""}`).join("\n")}`,
      );
    }

    // Pick the estimate to seed the ProjectBudget from. Preference order:
    //   1. Bid scenario B (the "baseline" middle option) if present
    //   2. The snapshot's linked estimate
    //   3. The first bid scenario estimate
    const budgetSeedEstimate =
      brief.bidScenarios.find((bs) => bs.label === "B" && bs.estimate)
        ?.estimate ??
      snap.estimate ??
      brief.bidScenarios.find((bs) => bs.estimate)?.estimate ??
      null;

    // Pull full line items for whichever estimate we seed from, the include
    // chain above only loaded them for snap.estimate.
    let budgetSeedLineItems: Awaited<
      ReturnType<typeof prisma.estimateLineItem.findMany>
    > = [];
    if (budgetSeedEstimate) {
      if (snap.estimate && budgetSeedEstimate.id === snap.estimate.id) {
        budgetSeedLineItems = snap.estimate.lineItems;
      } else {
        budgetSeedLineItems = await prisma.estimateLineItem.findMany({
          where: { estimateId: budgetSeedEstimate.id },
          orderBy: { sortOrder: "asc" },
        });
      }
    }

    const project = await prisma.$transaction(async (tx) => {
      await assertActiveProjectAvailable(user.tenantId, tx);
      // PE seam: donor Project display fields are parity columns; the money
      // bands (donor Float dollars) stay OFF the model (C2) since the seeded
      // Budget carries the numbers; PE status enum maps donor lifecycle into
      // `phase` (module 3 formalizes the full donor status model).
      void budgetLow;
      void budgetHigh;
      const p = await tx.project.create({
        data: {
          tenantId: user.tenantId,
          name: brief.title,
          clientId: brief.clientId,
          briefId: brief.id,
          agency: brief.agency ?? null,
          projectType: snap.projectType ?? brief.projectTypeHint ?? null,
          description: snap.summary,
          shootLocation: snap.market ?? brief.market ?? null,
          contactId: brief.contactId ?? null,
          startDate: brief.targetStartDate ?? null,
          endDate: brief.targetEndDate ?? null,
          deliverableNotes,
          notes: noteSections.join("\n\n"),
          status: "pre_production",
          phase: statusToPhase("pre_production"),
        },
      });
      await enqueueWebhookEvent(
        "project_created",
        projectCreatedEvent({ projectId: p.id, name: p.name, clientName: p.clientName, source: "brief_promoted" }),
        tx,
      );

      await tx.brief.update({
        where: { id: brief.id },
        data: { projectId: p.id, status: "promoted" },
      });

      if (snap.estimate && !snap.estimate.projectId) {
        await tx.estimate.update({
          where: { id: snap.estimate.id },
          data: { projectId: p.id },
        });
      }
      for (const bs of brief.bidScenarios) {
        if (bs.estimate && !bs.estimate.projectId) {
          await tx.estimate.update({
            where: { id: bs.estimate.id },
            data: { projectId: p.id },
          });
        }
      }

      if (deliverableRows.length > 0) {
        const deliverables = await tx.deliverable.createManyAndReturn({
          select: { id: true },
          data: deliverableRows.map((row, index) => ({
            tenantId: user.tenantId,
            projectId: p.id,
            title: `${row.platform} ${row.runtime}`,
            format: row.aspect,
            duration: row.runtime,
            platform: row.platform,
            deliverySpecs: {
              language: row.language,
              versions: row.versions,
              legalCopy: row.legalCopy,
            },
            sortOrder: index,
          })),
        });
        // deliverable_created for each one, in the promote's transaction.
        for (const deliverable of deliverables) {
          await emitDeliverableCreated(tx, deliverable.id);
        }
      }

      const riskSeeds = buildProjectRiskSeeds({
        risks: snap.risks,
        assumptions: snap.assumptions,
        exclusions: snap.exclusions,
      });
      if (riskSeeds.length > 0) {
        await tx.projectRisk.createMany({
          data: riskSeeds.map((risk) => ({
            tenantId: user.tenantId,
            projectId: p.id,
            ...risk,
          })),
        });
      }

      // Import the estimate into a ProjectBudget so the producer opens the
      // project with the contracted (signed) value and the estimate's line-item
      // shape already in place. The finance/billing engine (approvedRevenueCents,
      // suggestedBillingAction, margin) all key off contractedBaseCents. Shared
      // with estimate acceptance (convert + public portal) via
      // seedProjectBudgetFromEstimate so the money lands the same way through
      // every door. Seed when there is a value or line items to carry.
      if (
        budgetSeedEstimate &&
        (budgetSeedEstimate.totalCents > 0 || budgetSeedLineItems.length > 0)
      ) {
        await seedProjectBudgetFromEstimate(tx, {
          tenantId: user.tenantId,
          projectId: p.id,
          estimate: budgetSeedEstimate,
          lineItems: budgetSeedLineItems,
        });
      }

      return p;
    });

    try {
      await logActivity({
        type: "stage_change",
        description: `Promoted brief to project`,
        opportunityId: brief.opportunityId ?? undefined,
        projectId: project.id,
        metadata: { action: "promote" },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/scope-engine/briefs/[id]/promote (activity)" },
        actErr,
      );
    }

    return NextResponse.json(
      {
        projectId: project.id,
        href: projectCommandHref(project.id),
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof PlanLimitError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    logError({ route: "POST /api/scope-engine/briefs/[id]/promote" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
