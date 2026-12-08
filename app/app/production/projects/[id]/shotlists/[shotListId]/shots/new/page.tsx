import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ClosedProjectNotice from "@/components/wrap/ClosedProjectNotice";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ShotForm from "../ShotForm";

export const metadata = { title: "Add shot · Production Engine" };

// Add Shot. Reached from the "+ Add Shot" control on the shot list; the back
// button returns the producer to that list. ProjectShell comes from the
// projects/[id] layout above this route, and that layout serves closed
// projects, so this page carries its own closed-project guard the same way
// callsheets/new does. Without it the route renders a live create form on a
// wrapped job.
async function NewShotPage({
  params,
}: {
  params: Promise<{ id: string; shotListId: string }>;
}) {
  const { id: projectIdParam, shotListId } = await params;

  const project = await getWrapProject(projectIdParam);
  if (!project) notFound();
  if (isWrapReadOnly(project)) {
    return (
      <ClosedProjectNotice
        projectId={project.id}
        closedAt={project.closedAt ?? project.deletedAt}
        action="add a shot"
      />
    );
  }

  const shotList = await prisma.shotList.findFirst({
    where: { id: shotListId },
    select: {
      id: true,
      projectId: true,
      shots: {
        orderBy: { sortOrder: "asc" },
        select: { shotNumber: true },
      },
    },
  });

  if (!shotList) notFound();

  if (shotList.projectId !== projectIdParam) {
    redirect(
      `/app/production/projects/${shotList.projectId}/shotlists/${shotList.id}/shots/new`,
    );
  }

  const lastShotNumber =
    shotList.shots.length > 0
      ? shotList.shots[shotList.shots.length - 1].shotNumber
      : null;

  return (
    <AdminPaperPage width="standard">
      <ShotForm
        shotListId={shotList.id}
        backHref={`/app/production/projects/${shotList.projectId}/shotlists/${shotList.id}`}
        lastShotNumber={lastShotNumber}
      />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function NewShotPageScoped(
  ...args: Parameters<typeof NewShotPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => NewShotPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
