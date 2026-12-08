import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import type { ShotEntry, ShotListDetail } from "@/lib/production-types";
import FieldChecklistClient from "./FieldChecklistClient";

export const metadata = { title: "Field checklist · Production Engine" };

async function ShotListFieldPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // PE seam: scoped findFirst over bare findUnique for a caller-supplied id.
  const shotList = await prisma.shotList.findFirst({
    where: { id },
    include: {
      // PE seam: donor Project.title is Project.name here (module 3).
      project: { select: { id: true, name: true } },
      shots: {
        orderBy: { sortOrder: "asc" },
        include: {
          location: true,
          _count: {
            select: {
              castAssignments: true,
              creativeRefs: true,
              equipmentRefs: true,
            },
          },
        },
      },
    },
  });

  if (!shotList) notFound();

  const serialized: ShotListDetail = {
    id: shotList.id,
    projectId: shotList.projectId,
    scheduleDayId: shotList.scheduleDayId,
    title: shotList.title,
    sceneNumber: shotList.sceneNumber,
    workflowStatus: shotList.workflowStatus,
    workflowUpdatedAt: shotList.workflowUpdatedAt?.toISOString() ?? null,
    description: shotList.description,
    project: { id: shotList.project.id, title: shotList.project.name },
    createdAt: shotList.createdAt.toISOString(),
    updatedAt: shotList.updatedAt.toISOString(),
    shots: shotList.shots.map((shot): ShotEntry => ({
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
      locationId: shot.locationId,
      blockingNotes: shot.blockingNotes ?? null,
      cameraPlacement: shot.cameraPlacement ?? null,
      lightingPlotNotes: shot.lightingPlotNotes ?? null,
      location: shot.location
        ? {
            id: shot.location.id,
            name: shot.location.name,
            address: shot.location.address,
            city: shot.location.city,
            state: shot.location.region,
          }
        : null,
      _count: {
        castAssignments: shot._count.castAssignments,
        equipmentRefs: shot._count.equipmentRefs,
        creativeRefs: shot._count.creativeRefs,
      },
    })),
  };

  return <FieldChecklistClient shotList={serialized} />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ShotListFieldPageScoped(
  ...args: Parameters<typeof ShotListFieldPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ShotListFieldPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
