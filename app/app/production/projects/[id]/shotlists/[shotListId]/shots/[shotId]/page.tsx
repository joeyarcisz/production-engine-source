import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ClosedProjectNotice from "@/components/wrap/ClosedProjectNotice";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import type { ShotEntry } from "@/lib/production-types";
import ShotForm from "../ShotForm";

export const metadata = { title: "Edit shot · Production Engine" };

// Edit Shot. Reached from the edit control on a shot list row or storyboard
// card; the back button returns the producer to that list.
async function EditShotPage({
  params,
}: {
  params: Promise<{ id: string; shotListId: string; shotId: string }>;
}) {
  const { id: projectIdParam, shotListId, shotId } = await params;

  const shot = await prisma.shot.findFirst({
    where: { id: shotId },
    include: { shotList: { select: { id: true, projectId: true } } },
  });

  if (!shot || shot.shotListId !== shotListId) notFound();

  if (shot.shotList.projectId !== projectIdParam) {
    redirect(
      `/app/production/projects/${shot.shotList.projectId}/shotlists/${shotListId}/shots/${shot.id}`,
    );
  }

  const project = await getWrapProject(shot.shotList.projectId);
  if (!project) notFound();
  if (isWrapReadOnly(project)) {
    return <ClosedProjectNotice projectId={project.id} closedAt={project.closedAt ?? project.deletedAt} action="edit a shot" />;
  }

  const serialized: ShotEntry = {
    id: shot.id,
    shotNumber: shot.shotNumber,
    size: shot.size,
    movement: shot.movement,
    angle: shot.angle,
    lens: shot.lens,
    frameRate: shot.frameRate,
    equipment: shot.equipment,
    lighting: shot.lighting,
    description: shot.description,
    imageUrl: shot.imageUrl,
    notes: shot.notes,
    completed: shot.completed,
    ingestStatus: shot.ingestStatus,
    sourceLabel: shot.sourceLabel,
    fileCount: shot.fileCount,
    missingMedia: shot.missingMedia,
    ingestNotes: shot.ingestNotes,
    ingestedAt: shot.ingestedAt?.toISOString() ?? null,
    taggedAt: shot.taggedAt?.toISOString() ?? null,
    deliveredAt: shot.deliveredAt?.toISOString() ?? null,
    sortOrder: shot.sortOrder,
    estimatedDuration: shot.estimatedDuration ?? null,
    locationId: shot.locationId ?? null,
    blockingNotes: shot.blockingNotes ?? null,
    cameraPlacement: shot.cameraPlacement ?? null,
    lightingPlotNotes: shot.lightingPlotNotes ?? null,
  };

  return (
    <AdminPaperPage width="standard">
      <ShotForm
        shotListId={shotListId}
        backHref={`/app/production/projects/${shot.shotList.projectId}/shotlists/${shotListId}`}
        shot={serialized}
      />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function EditShotPageScoped(
  ...args: Parameters<typeof EditShotPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => EditShotPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
