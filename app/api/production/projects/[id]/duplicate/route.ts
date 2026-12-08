/**
 * POST /api/production/projects/[id]/duplicate
 *
 * Creates a new project seeded from an existing one. The reusable template
 * data (budget, crew, equipment, deliverables) gets copied; shoot-specific
 * operational data (call sheets, schedule, shot lists, activities, media
 * drives, etc.) does NOT: new project, new shoot.
 *
 * This is the primary "start new from similar" workflow: most
 * similar-to-the-last-one requests come after a project already exists with
 * its full budget, crew, and gear list. Estimate-duplicate exists separately
 * for the rare pre-promote case.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { enqueueWebhookEvent, projectCreatedEvent } from "@/lib/webhooks";
import { emitDeliverableCreated } from "@/lib/api-v1/webhook-payloads";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { assertActiveProjectAvailable } from "@/lib/billing/capacity";
import { PlanLimitError } from "@/lib/billing/plan-tiers";

const bodySchema = z.object({
  title: z.string().min(1).max(200).optional(),
  copyBudget: z.boolean().optional(),
  copyCrew: z.boolean().optional(),
  copyEquipment: z.boolean().optional(),
  copyDeliverables: z.boolean().optional(),
  copyReferences: z.boolean().optional(),
  copyTreatments: z.boolean().optional(),
});

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  const { id } = await params;

  let body: z.infer<typeof bodySchema>;
  try {
    const raw = await request.json().catch(() => ({}));
    body = bodySchema.parse(raw);
  } catch {
    return NextResponse.json(
      { error: "Invalid request body." },
      { status: 400 },
    );
  }

  const copyBudget = body.copyBudget ?? true;
  const copyCrew = body.copyCrew ?? true;
  const copyEquipment = body.copyEquipment ?? true;
  const copyDeliverables = body.copyDeliverables ?? true;
  const copyReferences = body.copyReferences ?? false;
  const copyTreatments = body.copyTreatments ?? false;

  try {
    const source = await prisma.project.findFirst({
      where: { id, deletedAt: null },
      include: {
        productionBudgets: {
          include: { lineItems: { orderBy: { sortOrder: "asc" } } },
          take: 1,
        },
        projectEquipments: true,
        projectCrew: true,
        deliverableItems: { orderBy: { sortOrder: "asc" } },
        referenceItems: { orderBy: { sortOrder: "asc" } },
        treatments: { orderBy: { version: "desc" }, take: 1 },
      },
    });

    if (!source) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    // PE seam: donor Project.title is Project.name here (module 3).
    const newTitle = body.title?.trim() || `Copy of ${source.name}`;

    const newProject = await prisma.$transaction(async (tx) => {
      await assertActiveProjectAvailable(source.tenantId, tx);
      const created = await tx.project.create({
        data: {
          // Stage 2 multi-tenancy: duplicate stays in the source's tenant.
          tenantId: source.tenantId,
          // PE extra (Client-FK Migration B): the duplicate inherits the
          // source's client spine.
          clientId: source.clientId,
          name: newTitle,
          clientName: source.clientName,
          clientLogoUrl: source.clientLogoUrl,
          contactId: source.contactId,
          projectType: source.projectType,
          description: source.description,
          agency: source.agency,
          director: source.director,
          producer: source.producer,
          deliverableNotes: source.deliverableNotes,
          shootLocation: source.shootLocation,
          budgetLowCents: source.budgetLowCents,
          budgetHighCents: source.budgetHighCents,
          notes: source.notes
            ? `${source.notes}\n\n(Duplicated from "${source.name}".)`
            : `Duplicated from "${source.name}".`,
          // Reset: dates, status/phase, PO number: new deal, new shoot.
          startDate: null,
          endDate: null,
          poNumber: null,
          status: "pre_production",
          phase: "pre_pro",
        },
      });

      const sourceBudget = source.productionBudgets[0];
      if (copyBudget && sourceBudget) {
        await tx.projectBudget.create({
          data: {
            tenantId: source.tenantId,
            projectId: created.id,
            notes: sourceBudget.notes,
            contingencyBps: sourceBudget.contingencyBps,
            insuranceBps: sourceBudget.insuranceBps,
            productionFeeBps: sourceBudget.productionFeeBps,
            contractedBaseCents: sourceBudget.contractedBaseCents,
            agencyFeeBps: sourceBudget.agencyFeeBps,
            agencyFeeCents: sourceBudget.agencyFeeCents,
            internalBudgetCents: sourceBudget.internalBudgetCents,
            billingTermsJson: sourceBudget.billingTermsJson ?? undefined,
            marginTargetBps: sourceBudget.marginTargetBps,
            lineItems: {
              create: sourceBudget.lineItems.map((line) => ({
                tenantId: source.tenantId,
                category: line.category,
                description: line.description,
                unitRateCents: line.unitRateCents,
                rateType: line.rateType,
                quantity: line.quantity,
                days: line.days,
                overtimeRateCents: line.overtimeRateCents,
                overtimeHours: line.overtimeHours,
                markupBps: line.markupBps,
                notes: line.notes,
                sortOrder: line.sortOrder,
              })),
            },
          },
        });
      }

      if (copyCrew && source.projectCrew.length > 0) {
        await tx.projectCrew.createMany({
          data: source.projectCrew.map((pc) => ({
            tenantId: source.tenantId,
            projectId: created.id,
            crewMemberId: pc.crewMemberId,
            name: pc.name,
            role: pc.role,
            dayRateCents: pc.dayRateCents,
            kitFeeCents: pc.kitFeeCents,
            notes: pc.notes,
          })),
        });
      }

      if (copyEquipment && source.projectEquipments.length > 0) {
        await tx.projectEquipment.createMany({
          data: source.projectEquipments.map((item) => ({
            tenantId: source.tenantId,
            projectId: created.id,
            gearItemId: item.gearItemId,
            name: item.name,
            category: item.category,
            quantity: item.quantity,
            dailyRateCents: item.dailyRateCents,
            notes: item.notes,
          })),
        });
      }

      if (copyDeliverables && source.deliverableItems.length > 0) {
        const deliverables = await tx.deliverable.createManyAndReturn({
          select: { id: true },
          data: source.deliverableItems.map((d) => ({
            tenantId: source.tenantId,
            projectId: created.id,
            title: d.title,
            description: d.description,
            format: d.format,
            duration: d.duration,
            platform: d.platform,
            deliverySpecs: d.deliverySpecs ?? undefined,
            notes: d.notes,
            sortOrder: d.sortOrder,
            clientVisible: d.clientVisible,
            // Reset: status, dueDate, deliveredAt, review rounds, asset URLs.
          })),
        });
        // deliverable_created for each copy, in the duplicate's transaction.
        for (const deliverable of deliverables) {
          await emitDeliverableCreated(tx, deliverable.id);
        }
      }

      if (copyReferences && source.referenceItems.length > 0) {
        await tx.referenceItem.createMany({
          data: source.referenceItems.map((r) => ({
            tenantId: source.tenantId,
            projectId: created.id,
            title: r.title,
            category: r.category,
            description: r.description,
            sourceAttribution: r.sourceAttribution,
            fileUrl: r.fileUrl,
            externalUrl: r.externalUrl,
            fileType: r.fileType,
            sortOrder: r.sortOrder,
          })),
        });
      }

      if (copyTreatments && source.treatments.length > 0) {
        const latest = source.treatments[0];
        await tx.treatment.create({
          data: {
            tenantId: source.tenantId,
            projectId: created.id,
            version: 1,
            title: latest.title,
            status: "DRAFT",
            content: latest.content,
            createdBy: latest.createdBy,
          },
        });
      }

      await enqueueWebhookEvent(
        "project_created",
        projectCreatedEvent({ projectId: created.id, name: created.name, clientName: created.clientName, source: "duplicated" }),
        tx,
      );

      return created;
    });

    try {
      await logActivity({
        type: "created",
        description: `Duplicated project "${source.name}" as "${newProject.name}"`,
        projectId: newProject.id,
        metadata: {
          action: "duplicate_project",
          sourceProjectId: source.id,
          copied: {
            budget: copyBudget && source.productionBudgets.length > 0,
            crew: copyCrew && source.projectCrew.length > 0,
            equipment: copyEquipment && source.projectEquipments.length > 0,
            deliverables:
              copyDeliverables && source.deliverableItems.length > 0,
            references: copyReferences && source.referenceItems.length > 0,
            treatments: copyTreatments && source.treatments.length > 0,
          },
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/production/projects/[id]/duplicate (activity)" },
        actErr,
      );
    }

    return NextResponse.json(
      { projectId: newProject.id, title: newProject.name },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof PlanLimitError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    logError({ route: "POST /api/production/projects/[id]/duplicate" }, error);
    return NextResponse.json(
      { error: "Failed to duplicate project" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
