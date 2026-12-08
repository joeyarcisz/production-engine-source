import { prisma } from "@/lib/prisma";
import { openClientRequestCounts } from "@/lib/client-request-counts";
import { requireTenant } from "@/lib/tenant-context";
import ProjectsPageClient from "./ProjectsPageClient";
import { projectListStatus, type ProjectSummary } from "@/lib/production-types";
import { projectPickPrompt } from "@/lib/project-pick-prompt";

export const metadata = { title: "Projects · Production Engine" };

async function ProjectsPage({
  searchParams,
}: {
  searchParams?: Promise<{ pick?: string }>;
}) {
  // `?pick=` arrives from the four creation routes that need a project before
  // they can do anything: /production/{callsheets,shotlists,schedule,
  // talent-callsheets}/new with no ?projectId to forward. They used to land
  // here silently, so the producer saw a list instead of the form they asked
  // for and had no way to know the click had worked.
  const pick = projectPickPrompt((await searchParams)?.pick);
  /*
   * Every project, on purpose, and projected to exactly what ProjectSummary
   * carries.
   *
   * The rows cannot be capped here. ProjectsPageClient does its own searching
   * and filtering, splits the set into active, archived and deleted, and counts
   * each status pill off the full list. A server-side `take:` would make the
   * search miss projects that exist and the pill counts wrong, which is worse
   * than a large payload.
   *
   * What was wrong was the COLUMNS. This read was an `include:`, so it pulled
   * every column of the Project table for every project a workspace had ever
   * opened, and then used twenty of them. The select below is the same list the
   * serializer under it names, and nothing else.
   */
  const projects = await prisma.project.findMany({
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      color: true,
      clientName: true,
      clientLogoUrl: true,
      status: true,
      phase: true,
      projectType: true,
      startDate: true,
      endDate: true,
      budgetLowCents: true,
      budgetHighCents: true,
      director: true,
      directorPersonId: true,
      producer: true,
      poNumber: true,
      deliverableNotes: true,
      shootLocation: true,
      agency: true,
      createdAt: true,
      deletedAt: true,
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

  const tenant = requireTenant();
  const openRequests = await openClientRequestCounts({
    role: tenant.role,
    sections: tenant.sections,
  });

  const serialized: ProjectSummary[] = projects.map((p) => ({
    id: p.id,
    // PE seam: the donor column is `title`; the twin spine column is `name`.
    // The server boundary aliases once so every client component stays verbatim.
    title: p.name,
    color: p.color,
    clientName: p.clientName,
    clientLogoUrl: p.clientLogoUrl,
    // PE seam: the twin ProjectStatus enum unions the donor lifecycle values
    // with the phase-0 spine (ACTIVE/COMPLETE/ARCHIVED); projectListStatus
    // maps the spine values onto the lifecycle ones the list can show and set.
    status: projectListStatus(p.status),
    // PE seam: twin phase is nullable (pre-module-2 rows); donor default is brief.
    phase: p.phase ?? "brief",
    projectType: p.projectType,
    startDate: p.startDate?.toISOString() ?? null,
    endDate: p.endDate?.toISOString() ?? null,
    // PE seam (C2): DB money is integer cents; donor components render dollars.
    budgetLow: p.budgetLowCents === null ? null : p.budgetLowCents / 100,
    budgetHigh: p.budgetHighCents === null ? null : p.budgetHighCents / 100,
    director: p.director,
    directorPersonId: p.directorPersonId,
    producer: p.producer,
    poNumber: p.poNumber,
    deliverableNotes: p.deliverableNotes,
    shootLocation: p.shootLocation,
    agency: p.agency,
    createdAt: p.createdAt.toISOString(),
    deletedAt: p.deletedAt?.toISOString() ?? null,
    _count: p._count,
    ...(openRequests ? { openClientRequests: openRequests.get(p.id) ?? 0 } : {}),
  }));

  return <ProjectsPageClient projects={serialized} pickPrompt={pick} />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProjectsPageScoped(
  ...args: Parameters<typeof ProjectsPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectsPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
