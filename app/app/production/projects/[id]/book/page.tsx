/**
 * Production Book root page. (GLM Admin clone, module 3 wave 4B.)
 *
 * The project root for the donor's Phase 1 redesign. Opens at:
 *   /app/production/projects/[id]/book
 *
 * The Project Shell wraps this page. Below the shell the Production Book
 * view auto-aggregates from the project's data into the canonical
 * production-binder layout.
 */

import { notFound } from "next/navigation";
import { getReadableProject } from "@/lib/project-utils";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { plannedDayCost } from "@/lib/schedule-day-cost";
import { getProjectShootDays } from "@/lib/call-sheet-days";
import { isoDayInZone } from "@/lib/dates";
import { projectBriefStatus, projectSetupNextAction } from "@/lib/project-setup-next-action";
import ProductionBookView, {
  type BookSafety,
  type BookWrap,
  type ProductionBookSnapshot,
  type LocationsSummary,
} from "./ProductionBookView";
import {
  reconcileBriefProject,
  briefChangedSincePromotion,
} from "@/lib/project-engine/promote-handoff";
import {
  productionBookBudgetShape,
  productionBookCinematographyShape,
} from "@/lib/production-book-loader";

export const metadata = { title: "Production book · Production Engine" };

const EMPTY_LOCATIONS_SUMMARY: LocationsSummary = {
  activeCount: 0,
  totalCount: 0,
  permitLinkedCount: 0,
  shootDayLinkedCount: 0,
  primary: null,
};

type ProjectLocationSummaryRow = {
  id: string;
  status: string;
  locationId: string;
  location: {
    id: string;
    name: string;
    city: string | null;
    region: string | null;
  };
};

function buildLocationsSummary(
  rows: ProjectLocationSummaryRow[],
  permitLinkedIds: Set<string>,
  shootDayLocationNames: Set<string>,
): LocationsSummary {
  if (!rows.length) return EMPTY_LOCATIONS_SUMMARY;
  const primary = rows.find((row) => row.status === "CONFIRMED") ?? rows[0]!;
  return {
    activeCount: rows.filter((row) => row.status !== "RELEASED").length,
    totalCount: rows.length,
    permitLinkedCount: rows.filter((row) => permitLinkedIds.has(row.id)).length,
    shootDayLinkedCount: rows.filter((row) =>
      shootDayLocationNames.has(row.location.name.trim().toLowerCase()),
    ).length,
    primary: {
      id: primary.location.id,
      name: primary.location.name,
      role: null,
      status: primary.status,
      placeLabel:
        [primary.location.city, primary.location.region]
          .filter(Boolean)
          .join(", ") || null,
    },
  };
}

async function ProductionBookPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const project = await getReadableProject(id, {
    where: { id },
    include: {
      contact: {
        select: { id: true, name: true, company: true, personId: true },
      },
      directorPerson: {
        select: {
          id: true,
          displayName: true,
          primaryEmail: true,
          phoneMobile: true,
          _count: {
            select: {
              contacts: { where: { deletedAt: null } },
              crewMembers: { where: { deletedAt: null } },
              castMembers: { where: { deletedAt: null } },
              talent: { where: { deletedAt: null } },
              vendorContacts: { where: { deletedAt: null } },
            },
          },
        },
      },
      callSheets: {
        orderBy: { shootDate: "asc" },
        include: { _count: { select: { crewCalls: true } } },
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
          // PE seam (C2): twin columns are integer cents.
          crewAssignments: { select: { rateCents: true } },
          equipmentAssignments: {
            select: { dailyRateCents: true, quantity: true },
          },
          shootDaySchedule: {
            select: {
              id: true,
              scheduleDayId: true,
              title: true,
              status: true,
              _count: { select: { blocks: true } },
            },
          },
        },
      },
      projectLocations: {
        include: {
          location: {
            include: {
              photos: { orderBy: { sortOrder: "asc" } },
              agreements: true,
            },
          },
        },
      },
      projectEquipments: { orderBy: { name: "asc" } },
      projectCrew: {
        include: {
          crewMember: {
            select: { id: true, name: true, email: true, phone: true },
          },
        },
      },
      productionBudgets: {
        take: 1,
        include: {
          lineItems: { orderBy: { sortOrder: "asc" } },
        },
      },
      referenceItems: {
        orderBy: [
          { category: "asc" },
          { sortOrder: "asc" },
          { createdAt: "asc" },
        ],
        select: {
          id: true,
          title: true,
          category: true,
          description: true,
          externalUrl: true,
          fileUrl: true,
          sortOrder: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      briefs: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          clientName: true,
          targetStartDate: true,
          targetEndDate: true,
          // PE seam (C2): donor budgetHint is Float dollars; twin stores cents.
          budgetHintCents: true,
          updatedAt: true,
          scopeCorrectionAt: true,
          contact: { select: { company: true } },
        },
      },
      cinematographyPlans: {
        orderBy: { updatedAt: "desc" },
        include: {
          versions: { orderBy: { version: "desc" } },
          actions: { orderBy: { createdAt: "desc" } },
          gearSuggestions: { orderBy: { createdAt: "desc" } },
          notes: { orderBy: { createdAt: "desc" } },
        },
      },
    },
  });

  if (!project) {
    notFound();
  }

  // Match the wire shape ProjectDetail expects (plannedDayCost per schedule
  // day, raw assignment arrays stripped). Mirrors the pattern in
  // ../page.tsx so the ProjectDetail type lines up cleanly.
  // PE seam: donor Project.title is Project.name in the twin, and money
  // columns are integer cents (C2) - both re-exposed donor-shape exactly once
  // at this boundary.
  const projectWithPlanningCost = {
    ...project,
    title: project.name,
    budgetLow:
      project.budgetLowCents === null ? null : project.budgetLowCents / 100,
    budgetHigh:
      project.budgetHighCents === null ? null : project.budgetHighCents / 100,
    projectEquipment: project.projectEquipments.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      dailyRateCents: item.dailyRateCents,
      quantity: item.quantity,
      notes: item.notes,
    })),
    budget: productionBookBudgetShape(project.productionBudgets[0]),
    scheduleDays: (project.scheduleDays ?? []).map(
      ({ crewAssignments, equipmentAssignments, ...rest }) => ({
        ...rest,
        // PE seam (C2): cents -> dollars exactly once before the donor-shape
        // cost helper runs.
        plannedDayCost: plannedDayCost(
          crewAssignments.map((c) => ({
            rate: c.rateCents === null ? null : c.rateCents / 100,
          })),
          equipmentAssignments.map((e) => ({
            dailyRate:
              e.dailyRateCents === null ? null : e.dailyRateCents / 100,
            quantity: e.quantity,
          })),
        ),
      }),
    ),
  };
  const serialized = JSON.parse(JSON.stringify(projectWithPlanningCost));

  // Counts for sections whose underlying data lives outside the typed
  // ProjectDetail shape. Wrapped defensively so a schema mismatch on any
  // single model collapses that section to a compact strip instead of
  // breaking the whole page.
  const [permitLinks, linkedEstimates] = await Promise.all([
    prisma.permit.findMany({
      where: { projectId: project.id, projectLocationId: { not: null } },
      select: { projectLocationId: true },
    }),
    prisma.estimate.findMany({
      where: { projectId: project.id },
      select: { id: true, estimateNumber: true },
      orderBy: { updatedAt: "desc" },
    }),
  ]);
  const locationsCount = project.projectLocations.length;
  const locationsSummary = buildLocationsSummary(
    project.projectLocations,
    new Set(
      permitLinks.flatMap((row) =>
        row.projectLocationId ? [row.projectLocationId] : [],
      ),
    ),
    new Set(
      project.scheduleDays.flatMap((day) =>
        day.locationName ? [day.locationName.trim().toLowerCase()] : [],
      ),
    ),
  );
  // Counts fall to `null` on query failure, not 0, so the section can
  // render an "Unavailable" hint instead of a misleading zero. See
  // NO-DASHBOARD-THEATER Rule 3: a zero-value tile must mean "the
  // answer is zero", never "the query crashed".
  const documentsCount = await prisma.document
    .count({ where: { projectId: project.id, status: { not: "CANCELLED" } } })
    .catch((e) => {
      logError({ route: "app/production/book:count:documents" }, e);
      return null;
    });
  const castCount = await prisma.projectCast
    .count({ where: { projectId: project.id } })
    .catch((e) => {
      logError({ route: "app/production/book:count:cast" }, e);
      return null;
    });

  // Treatment, Safety, Deliverables and Wrap used to be hard-coded empty in
  // the view ("until a Phase 2 PR extracts ..."), so no project could read
  // more than 9 of 13 however complete it was. Each now reads the records its
  // own page writes, and falls to null on failure like the counts above.
  const [treatmentRow, safetyRow, deliverableRows, wrap, workspaceBrand, externalLinkRows] = await Promise.all([
    prisma.treatment
      .findFirst({
        where: { projectId: project.id },
        orderBy: { version: "desc" },
        select: {
          title: true,
          status: true,
          version: true,
          tagline: true,
          directorName: true,
          _count: { select: { slides: true } },
        },
      })
      .catch((e) => {
        logError({ route: "app/production/book:treatment" }, e);
        return null;
      }),
    prisma.safetyPlan
      .findFirst({
        where: { projectId: project.id },
        select: {
          hospitalName: true,
          hospitalDistance: true,
          emergencyContacts: true,
          risks: { select: { status: true } },
          _count: { select: { equipment: true, certifications: true, files: true } },
        },
      })
      .catch((e) => {
        logError({ route: "app/production/book:safety" }, e);
        return null;
      }),
    prisma.deliverable
      .findMany({
        where: { projectId: project.id },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, title: true, status: true, platform: true, dueDate: true },
      })
      .catch((e) => {
        logError({ route: "app/production/book:deliverables" }, e);
        return null;
      }),
    Promise.all([
      prisma.wrapPacket.findFirst({
        where: { projectId: project.id },
        orderBy: { version: "desc" },
        select: { version: true },
      }),
      prisma.openIssue.count({ where: { projectId: project.id, status: "open" } }),
      prisma.archiveRecord.count({ where: { projectId: project.id } }),
      prisma.learningCapture.count({ where: { projectId: project.id } }),
    ])
      .then(
        ([packet, openIssueCount, archiveRecordCount, learningCount]): BookWrap => ({
          latestPacketVersion: packet?.version ?? null,
          openIssueCount,
          archiveRecordCount,
          learningCaptured: learningCount > 0,
        }),
      )
      .catch((e) => {
        logError({ route: "app/production/book:wrap" }, e);
        return null;
      }),
    getWorkspaceBrand(),
    prisma.externalLink
      .findMany({
        where: { projectId: project.id },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          provider: true,
          label: true,
          url: true,
          createdVia: true,
          deliverable: { select: { title: true } },
        },
      })
      .catch((e) => {
        logError({ route: "app/production/book:external-links" }, e);
        return [];
      }),
  ]);
  const safety: BookSafety | null = safetyRow
    ? {
        hospitalName: safetyRow.hospitalName,
        hospitalDistance: safetyRow.hospitalDistance,
        emergencyContactCount: Array.isArray(safetyRow.emergencyContacts)
          ? safetyRow.emergencyContacts.length
          : 0,
        riskCount: safetyRow.risks.length,
        openRiskCount: safetyRow.risks.filter((risk) => risk.status === "IDENTIFIED").length,
        equipmentCount: safetyRow._count.equipment,
        certificationCount: safetyRow._count.certifications,
        fileCount: safetyRow._count.files,
      }
    : null;

  // Prompt 6: brief <-> project reconciliation + promotion snapshot state. The
  // project and its records are canonical after promotion; the brief is a
  // frozen origin reference. Surface divergence and a "changed since" flag.
  const originBrief = project.briefs?.[0] ?? null;
  const reconcileFlags = originBrief
    ? reconcileBriefProject(
        {
          title: originBrief.title,
          clientName: originBrief.clientName,
          contactCompany: originBrief.contact?.company ?? null,
          targetStartDate: originBrief.targetStartDate,
          targetEndDate: originBrief.targetEndDate,
          // PE seam (C2): cents -> dollars for the donor-shape reconciler.
          budgetHint:
            originBrief.budgetHintCents === null
              ? null
              : originBrief.budgetHintCents / 100,
        },
        {
          title: project.name,
          clientName: project.clientName,
          startDate: project.startDate,
          endDate: project.endDate,
          budgetLow: projectWithPlanningCost.budgetLow,
          budgetHigh: projectWithPlanningCost.budgetHigh,
        },
      )
    : [];
  const briefSnapshot = originBrief
    ? {
        briefId: originBrief.id,
        briefTitle: originBrief.title,
        snapshotAt: project.createdAt.toISOString(),
        changedSince: briefChangedSincePromotion(
          originBrief.updatedAt,
          originBrief.scopeCorrectionAt,
          project.createdAt,
        ),
      }
    : null;
  const sourceEstimateRow =
    linkedEstimates.find((estimate) => estimate.estimateNumber) ?? null;
  const sourceEstimate = sourceEstimateRow?.estimateNumber
    ? {
        id: sourceEstimateRow.id,
        estimateNumber: sourceEstimateRow.estimateNumber,
      }
    : null;

  const generatedAt = new Date();
  const hasBriefSnapshot = Boolean(briefSnapshot);
  // A closed job renders read-only (lib/wrap-access.ts), so there is no next
  // setup step to suggest.
  const readOnly = isWrapReadOnly(project);
  let nextAction = readOnly
    ? null
    : projectSetupNextAction(serialized, hasBriefSnapshot);
  if (nextAction && projectBriefStatus(serialized, hasBriefSnapshot) &&
      (project.scheduleDays.length > 0 || project.callSheets.length > 0)) {
    const shootDays = await getProjectShootDays(project.id).catch((error) => {
      logError({ route: "app/production/book:shoot-days" }, error);
      return null;
    });
    nextAction = projectSetupNextAction(serialized, hasBriefSnapshot, {
      shootDays,
      today: isoDayInZone(generatedAt),
    });
  }

  const snapshot: ProductionBookSnapshot = {
    project: serialized,
    documentsCount,
    castCount,
    locationsCount,
    locationsSummary,
    cinematographyPlans: productionBookCinematographyShape(
      project.cinematographyPlans,
    ),
    generatedAt,
    nextAction,
    readOnly,
    // What each share route's GET reports as enabled. A plan's revoke stamps
    // shareRevokedAt, and its share state reads that stamp as no link.
    clientLinks: {
      book: Boolean(project.shareToken),
      budget: Boolean(project.productionBudgets[0]?.shareToken),
      cinematographyPlans: project.cinematographyPlans
        .filter((plan) => plan.shareToken && !plan.shareRevokedAt)
        .map((plan) => ({ id: plan.id, title: plan.title })),
    },
    reconcileFlags,
    briefSnapshot,
    sourceEstimate,
    treatment: treatmentRow
      ? {
          title: treatmentRow.title,
          status: treatmentRow.status,
          version: treatmentRow.version,
          tagline: treatmentRow.tagline,
          directorName: treatmentRow.directorName,
          slideCount: treatmentRow._count.slides,
        }
      : null,
    safety,
    deliverables: deliverableRows
      ? deliverableRows.map((row) => ({
          id: row.id,
          title: row.title,
          status: row.status,
          platform: row.platform,
          dueDate: row.dueDate ? row.dueDate.toISOString() : null,
        }))
      : null,
    wrap,
    workspaceBrand: { companyName: workspaceBrand.companyName, logoUrl: workspaceBrand.logoUrl },
    externalLinks: externalLinkRows.map((link) => ({
      id: link.id,
      provider: link.provider,
      label: link.label,
      url: link.url,
      createdVia: link.createdVia,
      deliverableTitle: link.deliverable?.title ?? null,
    })),
  };

  return (
    <ProductionBookView snapshot={snapshot} />
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProductionBookPageScoped(
  ...args: Parameters<typeof ProductionBookPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    ProductionBookPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
