export const metadata = { title: "Add schedule block · Production Engine" };

import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ClosedProjectNotice from "@/components/wrap/ClosedProjectNotice";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ScheduleBlockForm from "@/components/admin/production/ScheduleBlockForm";

/**
 * ?returnTo= is producer-supplied, so it is only honoured when it is a relative
 * admin path. A protocol-relative value (`//evil.example`) reads as relative to
 * the browser but absolute to the network, hence the second check.
 */
function resolveBackHref(
  returnTo: string | string[] | undefined,
  projectId: string,
): string {
  const candidate = Array.isArray(returnTo) ? returnTo[0] : returnTo;
  if (
    candidate &&
    candidate.startsWith("/app/") &&
    !candidate.startsWith("//")
  ) {
    return candidate;
  }
  return `/app/production/projects/${projectId}?tab=schedule`;
}

/**
 * Add Block. Reached from the "+ Add Block" control on the shoot day schedule
 * editor, which mounts on the project Schedule tab and on the call sheet detail
 * page. The editor passes the surface it was on as ?returnTo=, so save and
 * cancel return the producer to the one they came from.
 *
 * ProjectShell comes from the projects/[id] layout above this route, and that
 * layout serves closed projects, so this page carries its own closed-project
 * guard the same way callsheets/new does. Without it the route renders a live
 * create form on a wrapped job.
 */
async function NewScheduleBlockPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; scheduleId: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { id: projectIdParam, scheduleId } = await params;
  const { returnTo } = await searchParams;

  const project = await getWrapProject(projectIdParam);
  if (!project) notFound();
  if (isWrapReadOnly(project)) {
    return (
      <ClosedProjectNotice
        projectId={project.id}
        closedAt={project.closedAt ?? project.deletedAt}
        action="add a schedule block"
      />
    );
  }

  const schedule = await prisma.shootDaySchedule.findFirst({
    where: { id: scheduleId },
    select: { id: true, projectId: true },
  });

  if (!schedule) notFound();

  if (schedule.projectId !== projectIdParam) {
    redirect(
      `/app/production/projects/${schedule.projectId}/shoot-day-schedules/${schedule.id}/blocks/new`,
    );
  }

  // Shot and location pickers on the form are project-wide, same as the editor.
  const [shots, locations] = await Promise.all([
    prisma.shot.findMany({
      where: { shotList: { projectId: schedule.projectId } },
      orderBy: [{ shotListId: "asc" }, { sortOrder: "asc" }],
      select: { id: true, shotNumber: true, size: true, description: true },
    }),
    prisma.location.findMany({
      where: {
        projectLocations: { some: { projectId: schedule.projectId } },
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true, address: true, city: true, state: true },
    }),
  ]);

  return (
    <AdminPaperPage width="standard">
      <ScheduleBlockForm
        projectId={schedule.projectId}
        scheduleId={schedule.id}
        backHref={resolveBackHref(returnTo, schedule.projectId)}
        shots={shots}
        locations={locations}
      />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function NewScheduleBlockPageScoped(
  ...args: Parameters<typeof NewScheduleBlockPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    NewScheduleBlockPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
