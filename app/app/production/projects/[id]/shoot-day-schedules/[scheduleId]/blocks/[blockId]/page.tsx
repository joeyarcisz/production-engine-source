export const metadata = { title: "Edit schedule block · Production Engine" };

import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ClosedProjectNotice from "@/components/wrap/ClosedProjectNotice";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import type { ScheduleBlockEntry } from "@/lib/production-types";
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
 * Edit Block. Reached by clicking a block on the shoot day schedule editor.
 * Deleting a block stays on the editor, so this page has no destructive action
 * and uses the same closed-project notice as the create form.
 */
async function EditScheduleBlockPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; scheduleId: string; blockId: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { id: projectIdParam, scheduleId, blockId } = await params;
  const { returnTo } = await searchParams;

  const block = await prisma.scheduleBlock.findFirst({
    where: { id: blockId },
    include: { shootDaySchedule: { select: { id: true, projectId: true } } },
  });

  if (!block || block.shootDayScheduleId !== scheduleId) notFound();

  const projectId = block.shootDaySchedule.projectId;

  if (projectId !== projectIdParam) {
    redirect(
      `/app/production/projects/${projectId}/shoot-day-schedules/${scheduleId}/blocks/${block.id}`,
    );
  }

  const project = await getWrapProject(projectId);
  if (!project) notFound();
  if (isWrapReadOnly(project)) {
    return <ClosedProjectNotice projectId={project.id} closedAt={project.closedAt ?? project.deletedAt} action="edit a schedule block" />;
  }

  const serialized: ScheduleBlockEntry = {
    id: block.id,
    blockType: block.blockType,
    track: block.track,
    startTime: block.startTime,
    endTime: block.endTime,
    title: block.title,
    description: block.description,
    sortOrder: block.sortOrder,
    shotId: block.shotId,
    locationId: block.locationId,
  };

  // Shot and location pickers on the form are project-wide, same as the editor.
  const [shots, locations] = await Promise.all([
    prisma.shot.findMany({
      where: { shotList: { projectId } },
      orderBy: [{ shotListId: "asc" }, { sortOrder: "asc" }],
      select: { id: true, shotNumber: true, size: true, description: true },
    }),
    prisma.location.findMany({
      where: { projectLocations: { some: { projectId } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, address: true, city: true, state: true },
    }),
  ]);

  return (
    <AdminPaperPage width="standard">
      <ScheduleBlockForm
        projectId={projectId}
        scheduleId={scheduleId}
        backHref={resolveBackHref(returnTo, projectId)}
        block={serialized}
        shots={shots}
        locations={locations}
      />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function EditScheduleBlockPageScoped(
  ...args: Parameters<typeof EditScheduleBlockPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    EditScheduleBlockPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
