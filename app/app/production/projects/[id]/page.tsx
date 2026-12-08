import { prisma } from "@/lib/prisma";
import { getActiveProject } from "@/lib/project-utils";
import { notFound, redirect } from "next/navigation";
import ProjectDetailClient from "./ProjectDetailClient";
import ProjectTruthStrip from "./ProjectTruthStrip";
// Module 3, wave 5: the command-intelligence engine is cloned, so this page
// restores the donor's cached-or-run command audit verbatim (the wave-2B
// neutral-pending scaffold is retired). The schema-unavailable fallback is
// donor-faithful for a database that predates the intelligence migration.
import {
  loadLatestProjectCommandAudit,
  runProjectCommandAudit,
} from "@/lib/production-intelligence/run-project-command-audit";
import {
  buildSchemaUnavailableCommandAudit,
  isPrismaSchemaUnavailableError,
} from "@/lib/production-intelligence/schema-errors";
import { plannedDayCost } from "@/lib/schedule-day-cost";
import { attachTaskAssignees } from "@/lib/task-assignees";
import { attachCrewBookings } from "@/lib/project-crew-booking-link";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { EXAMPLE_ID_PREFIX, isExampleRecordId } from "@/lib/example-project";
import type { ProjectPhase } from "@prisma/client";

export const metadata = { title: "Project overview · Production Engine" };

function firstQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

async function getProjectCommandAudit(projectId: string, phase: ProjectPhase) {
  try {
    const cachedAudit = await loadLatestProjectCommandAudit(projectId);
    if (cachedAudit) return cachedAudit;

    return await runProjectCommandAudit({
      projectId,
      generatedBy: "system",
      persist: false,
    });
  } catch (error) {
    if (isPrismaSchemaUnavailableError(error)) {
      console.warn(
        "Project command intelligence schema is not available yet; rendering schema audit.",
      );
      return buildSchemaUnavailableCommandAudit(projectId, phase);
    }
    throw error;
  }
}

async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = searchParams ? await searchParams : {};

  if (!firstQueryValue(query.tab) && !firstQueryValue(query.mode)) {
    // A closed job lands on its Book too: the Book renders it read-only
    // (lib/project-utils getReadableProject).
    redirect(`/app/production/projects/${id}/book`);
  }

  const project = await getActiveProject(id, {
    where: { id },
    include: {
      contact: {
        select: { id: true, name: true, company: true },
      },
      callSheets: {
        orderBy: { shootDate: "desc" },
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
          // Pulled only to compute the planning-cost rollup before the client
          // renders. Mirrors /api/production/schedule GET. Stripped below.
          // PE seam (C2): cents columns, converted to dollars for the rollup.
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
      projectEquipments: { orderBy: [{ category: "asc" }, { name: "asc" }] },
      projectLocations: {
        include: { location: true },
        orderBy: { createdAt: "asc" },
      },
      projectCrew: {
        include: {
          crewMember: {
            select: { id: true, name: true, email: true, phone: true },
          },
        },
      },
      taskBoard: {
        include: {
          tasks: {
            orderBy: { position: "asc" },
            take: 10,
          },
        },
      },
    },
  });

  if (!project) {
    notFound();
  }

  const topTasksWithAssignees = await attachTaskAssignees(
    project.taskBoard?.tasks ?? [],
  );

  // Parallelize the independent lookups for the edit form and crew add form.
  const [contacts, crewMembers, inventory, workspaceTimeZone] = await Promise.all([
    prisma.contact.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, company: true },
    }),
    prisma.crewMember.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        role: true,
        dayRateCents: true,
        kitFeeCents: true,
      },
    }),
    prisma.gearItem.findMany({
      where: { active: true, ...(isExampleRecordId(id) ? {} : { id: { not: { startsWith: EXAMPLE_ID_PREFIX } } }) },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        dailyRateCents: true,
        category: true,
      },
    }),
    getTenantTimeZone(),
  ]);
  const workspaceBrand = await getWorkspaceBrand();

  const commandAudit = await getProjectCommandAudit(
    project.id,
    project.phase ?? "brief",
  );

  const serialize = <T extends Record<string, unknown>>(obj: T) =>
    JSON.parse(JSON.stringify(obj));

  // Roll up planning cost per schedule day and drop the raw assignment arrays
  // before serialization. Keeps the wire format one scalar per day; mirrors
  // /api/production/schedule GET.
  // PE seam (C2): DB money is integer cents; every donor client component
  // renders dollars, so the boundary converts once here (rates, budget band)
  // and aliases the donor `title` column onto the twin spine `name`.
  const projectWithPlanningCost = {
    ...project,
    taskBoard: project.taskBoard
      ? { ...project.taskBoard, tasks: topTasksWithAssignees }
      : null,
    title: project.name,
    phase: project.phase ?? "brief",
    budgetLow:
      project.budgetLowCents === null ? null : project.budgetLowCents / 100,
    budgetHigh:
      project.budgetHighCents === null ? null : project.budgetHighCents / 100,
    projectCrew: (await attachCrewBookings(project.id, project.projectCrew ?? [])).map(
      ({ dayRateCents, kitFeeCents, ...crew }) => ({
        ...crew,
        dayRate: dayRateCents === null ? null : dayRateCents / 100,
        kitFee: kitFeeCents === null ? null : kitFeeCents / 100,
      }),
    ),
    projectEquipment: (project.projectEquipments ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      itemName: item.name,
      category: item.category,
      dailyRateCents: item.dailyRateCents,
      dailyRate:
        item.dailyRateCents === null ? null : item.dailyRateCents / 100,
      quantity: item.quantity,
      notes: item.notes,
    })),
    scheduleDays: (project.scheduleDays ?? []).map(
      ({ crewAssignments, equipmentAssignments, ...rest }) => ({
        ...rest,
        plannedDayCost: plannedDayCost(
          crewAssignments.map((a) => ({
            rate: a.rateCents === null ? null : a.rateCents / 100,
          })),
          equipmentAssignments.map((a) => ({
            dailyRate:
              a.dailyRateCents === null ? null : a.dailyRateCents / 100,
            quantity: a.quantity,
          })),
        ),
      }),
    ),
  };

  const serializedProject = serialize(projectWithPlanningCost);

  // ProjectDetailClient renders below the sticky shell rows that
  // app/app/production/projects/[id]/layout.tsx provides. Tab-bound visits
  // land here; bare visits to the project URL redirect to ?tab=overview above.
  return (
    <ProjectDetailClient
      project={serializedProject}
      workspaceTimeZone={workspaceTimeZone}
      workspaceBrand={{ companyName: workspaceBrand.companyName, logoUrl: workspaceBrand.logoUrl }}
      crewMembers={crewMembers.map(
        ({ dayRateCents, kitFeeCents, ...member }) => ({
          ...member,
          dayRate: dayRateCents === null ? null : dayRateCents / 100,
          kitFee: kitFeeCents === null ? null : kitFeeCents / 100,
        }),
      )}
      contacts={contacts.map(serialize)}
      locations={JSON.parse(JSON.stringify(project.projectLocations))}
      inventory={inventory.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category ?? "Uncategorized",
        dailyRate: item.dailyRateCents === null ? 0 : item.dailyRateCents / 100,
      }))}
      inventoryCategories={Array.from(
        new Set(
          inventory.map((item) => item.category ?? "Uncategorized"),
        ),
      ).sort()}
      truthStrip={
        <ProjectTruthStrip
          project={serializedProject}
          audit={commandAudit}
          lastAuditAt={
            commandAudit.lastAuditId ? commandAudit.generatedAt : null
          }
        />
      }
      initialTabParam={firstQueryValue(query.tab)}
      initialEditParam={firstQueryValue(query.edit)}
    />
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProjectDetailPageScoped(
  ...args: Parameters<typeof ProjectDetailPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectDetailPage(...args));
  if (rendered === null) {
    const { redirect: redirectTo } = await import("next/navigation");
    redirectTo("/sign-in");
  }
  return rendered;
}
