import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ClosedProjectNotice from "@/components/wrap/ClosedProjectNotice";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ShotImportForm from "./ShotImportForm";

export const metadata = { title: "Import shots · Production Engine" };

// Import Shots. Reached from the "Import" control on the shot list; the back
// button returns the producer to that list.
async function ImportShotsPage({
  params,
}: {
  params: Promise<{ id: string; shotListId: string }>;
}) {
  const { id: projectIdParam, shotListId } = await params;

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
      `/app/production/projects/${shotList.projectId}/shotlists/${shotList.id}/import`,
    );
  }

  const project = await getWrapProject(shotList.projectId);
  if (!project) notFound();
  if (isWrapReadOnly(project)) {
    return <ClosedProjectNotice projectId={project.id} closedAt={project.closedAt ?? project.deletedAt} action="import shots" />;
  }

  const lastShotNumber =
    shotList.shots.length > 0
      ? shotList.shots[shotList.shots.length - 1].shotNumber
      : null;

  return (
    <AdminPaperPage width="standard">
      <ShotImportForm
        shotListId={shotList.id}
        projectId={shotList.projectId}
        backHref={`/app/production/projects/${shotList.projectId}/shotlists/${shotList.id}`}
        lastShotNumber={lastShotNumber}
      />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ImportShotsPageScoped(
  ...args: Parameters<typeof ImportShotsPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ImportShotsPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
