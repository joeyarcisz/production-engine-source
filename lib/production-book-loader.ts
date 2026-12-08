/**
 * Shared loader: returns the full project payload needed by the
 * ProductionBook component. Used by both the admin preview and the
 * public share routes so the data contract stays in one place.
 * (GLM Admin clone, module 3 wave 4B.)
 */
import { prisma } from "./prisma";
import { getActiveProject } from "./project-utils";
import { lineGrandTotalCents } from "./budget-utils";

const BOOK_INCLUDE = {
  treatments: {
    orderBy: { version: "desc" as const },
    include: { files: true },
  },
  referenceItems: { orderBy: { sortOrder: "asc" as const } },
  projectLocations: {
    include: {
      location: {
        include: {
          photos: { orderBy: { sortOrder: "asc" as const } },
          agreements: true,
        },
      },
    },
  },
  safetyPlan: {
    include: {
      risks: { orderBy: { sortOrder: "asc" as const } },
      equipment: true,
      certifications: { include: { crewMember: true } },
      files: true,
    },
  },
  projectCrew: { include: { crewMember: true } },
  scheduleDays: {
    orderBy: { date: "asc" as const },
    include: {
      crewAssignments: true,
      equipmentAssignments: true,
    },
  },
  callSheets: {
    orderBy: { shootDate: "asc" as const },
    include: { crewCalls: true },
  },
  shotLists: {
    orderBy: { title: "asc" as const },
    include: { shots: { orderBy: { sortOrder: "asc" as const } } },
  },
  cinematographyPlans: {
    orderBy: { updatedAt: "desc" as const },
    include: {
      versions: { orderBy: { version: "desc" as const } },
      actions: { orderBy: { createdAt: "desc" as const } },
      gearSuggestions: { orderBy: { createdAt: "desc" as const } },
      notes: { orderBy: { createdAt: "desc" as const } },
    },
  },
  projectEquipments: { orderBy: { name: "asc" as const } },
  deliverableItems: {
    orderBy: { sortOrder: "asc" as const },
    include: {
      _count: { select: { versions: true } },
    },
  },
  productionBudgets: {
    take: 1,
    include: {
      lineItems: { orderBy: { sortOrder: "asc" as const } },
    },
  },
} as const;

type BookProjectRow = NonNullable<Awaited<ReturnType<typeof loadRowById>>>;

function loadRowById(id: string) {
  return getActiveProject(id, { include: BOOK_INCLUDE });
}

/**
 * Re-expose the donor wire shape once at this boundary before the verbatim
 * ProductionBook component renders it.
 */
type JsonRecord = Record<string, unknown>;

function jsonRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

export function productionBookBudgetShape(
  budget: BookProjectRow["productionBudgets"][number] | null | undefined,
) {
  if (!budget) return null;
  const lineItems = budget.lineItems.map((line) => {
    const amountCents = lineGrandTotalCents(line);
    return {
      ...line,
      quantity: Number(line.quantity),
      days: Number(line.days),
      overtimeHours: Number(line.overtimeHours),
      rate: line.unitRateCents / 100,
      otRate: line.overtimeRateCents / 100,
      markupPercent: line.markupBps / 100,
      actual: line.actualCents === null ? null : line.actualCents / 100,
      amount: amountCents / 100,
      actualAmount: line.actualCents === null ? null : line.actualCents / 100,
      amountCents,
    };
  });
  const subtotalCents = lineItems
    .filter((line) => /^[A-I]$/.test(line.category))
    .reduce((sum, line) => sum + line.amountCents, 0);
  const insuranceCents = Math.round(
    (subtotalCents * budget.insuranceBps) / 10_000,
  );
  const contingencyCents = Math.round(
    (subtotalCents * budget.contingencyBps) / 10_000,
  );
  const productionFeeCents = Math.round(
    (subtotalCents * budget.productionFeeBps) / 10_000,
  );
  const grandTotalCents =
    subtotalCents + insuranceCents + contingencyCents + productionFeeCents;
  return {
    ...budget,
    contingencyPercent: budget.contingencyBps / 100,
    insurancePercent: budget.insuranceBps / 100,
    productionFeePercent: budget.productionFeeBps / 100,
    agencyFeePercent:
      budget.agencyFeeBps === null ? null : budget.agencyFeeBps / 100,
    marginTargetPercent:
      budget.marginTargetBps === null ? null : budget.marginTargetBps / 100,
    lineItems,
    subtotalCents,
    grandTotalCents,
    grandTotal: grandTotalCents / 100,
  };
}

export function productionBookCinematographyShape(
  plans: BookProjectRow["cinematographyPlans"],
) {
  return plans.map((plan) => {
    const content = jsonRecord(plan.versions[0]?.content);
    return {
      ...plan,
      audience:
        typeof content.audience === "string" ? content.audience : "internal",
      needsDpConfirmation: content.needsDpConfirmation === true,
      includedInProductionBook: content.includedInProductionBook !== false,
      currentVersion: plan.versions[0]?.version ?? 0,
      versions: plan.versions.map((version) => {
        const fields = jsonRecord(version.content);
        return {
          ...version,
          look: typeof fields.look === "string" ? fields.look : "",
          cameraAndLensing:
            typeof fields.cameraAndLensing === "string"
              ? fields.cameraAndLensing
              : "",
          lighting: typeof fields.lighting === "string" ? fields.lighting : "",
        };
      }),
    };
  });
}

function toDonorShape(project: BookProjectRow) {
  return {
    ...project,
    // PE seam: donor Project.title is Project.name in the twin.
    title: project.name,
    // PE seam (C2): twin columns are integer cents; donor renders dollars.
    projectCrew: project.projectCrew.map(
      ({ dayRateCents, kitFeeCents, ...pc }) => ({
        ...pc,
        dayRate: dayRateCents === null ? null : dayRateCents / 100,
        kitFee: kitFeeCents === null ? null : kitFeeCents / 100,
      }),
    ),
    projectLocations: project.projectLocations.map((row) => ({
      ...row,
      role: null,
      location: {
        ...row.location,
        state: row.location.region,
        zip: null,
        dayRate:
          row.location.dayRateCents === null
            ? null
            : row.location.dayRateCents / 100,
      },
    })),
    projectEquipment: project.projectEquipments.map((item) => ({
      ...item,
      itemName: item.name,
      dailyRate:
        item.dailyRateCents === null ? null : item.dailyRateCents / 100,
    })),
    cinematographyPlans: productionBookCinematographyShape(
      project.cinematographyPlans,
    ),
    budget: productionBookBudgetShape(project.productionBudgets[0]),
  };
}

export async function loadProjectForBookById(id: string) {
  const project = await loadRowById(id);
  return project ? toDonorShape(project) : null;
}

// findFirst with an explicit deletedAt filter so a closed or soft-deleted
// project's book 404s instead of staying publicly reachable at its share token
// (shareToken is not cleared on close or delete). shareToken is globally
// unique, so for live projects this finds the same row findUnique would have.
function sharedBookWhere(token: string) {
  return { shareToken: token, deletedAt: null };
}

export async function loadProjectForBookByShareToken(token: string) {
  const project = await prisma.project.findFirst({
    where: sharedBookWhere(token),
    include: BOOK_INCLUDE,
  });
  return project ? toDonorShape(project) : null;
}

/**
 * Whether a share token opens a Book right now, by the same rule as the loader
 * above. The public page's metadata asks this, so a closed job's 404 is titled
 * like an unknown token's instead of carrying the workspace's name.
 */
export async function isBookShareOpen(token: string) {
  const project = await prisma.project.findFirst({
    where: sharedBookWhere(token),
    select: { id: true },
  });
  return project !== null;
}
