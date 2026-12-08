import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import ShotListDetailClient from "./ShotListDetailClient";
import type { ShotListDetail, ShotEntry } from "@/lib/production-types";

export const metadata = { title: "Shot list · Production Engine" };

async function ShotListDetailPage({
  params,
}: {
  params: Promise<{ id: string; shotListId: string }>;
}) {
  const { id: projectIdParam, shotListId } = await params;

  // PE seam: scoped findFirst over bare findUnique for a caller-supplied id.
  const shotList = await prisma.shotList.findFirst({
    where: { id: shotListId },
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

  // Canonicalize: a shot list reached under the wrong project segment bounces
  // to its real project so the shell header always matches the data.
  if (shotList.projectId !== projectIdParam) {
    redirect(
      `/app/production/projects/${shotList.projectId}/shotlists/${shotList.id}`,
    );
  }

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
    shots: shotList.shots.map((s): ShotEntry => ({
      id: s.id,
      shotNumber: s.shotNumber,
      size: s.size,
      movement: s.movement,
      angle: s.angle,
      lens: s.lens,
      frameRate: s.frameRate,
      equipment: s.equipment,
      lighting: s.lighting,
      description: s.description,
      imageUrl: s.imageUrl,
      notes: s.notes,
      completed: s.completed,
      ingestStatus: s.ingestStatus,
      sourceLabel: s.sourceLabel,
      fileCount: s.fileCount,
      missingMedia: s.missingMedia,
      ingestNotes: s.ingestNotes,
      ingestedAt: s.ingestedAt?.toISOString() ?? null,
      taggedAt: s.taggedAt?.toISOString() ?? null,
      deliveredAt: s.deliveredAt?.toISOString() ?? null,
      sortOrder: s.sortOrder,
      estimatedDuration: s.estimatedDuration ?? null,
      locationId: s.locationId,
      blockingNotes: s.blockingNotes ?? null,
      cameraPlacement: s.cameraPlacement ?? null,
      lightingPlotNotes: s.lightingPlotNotes ?? null,
      location: s.location
        ? {
            id: s.location.id,
            name: s.location.name,
            address: s.location.address,
            city: s.location.city,
            state: s.location.region,
          }
        : null,
      _count: {
        castAssignments: s._count.castAssignments,
        equipmentRefs: s._count.equipmentRefs,
        creativeRefs: s._count.creativeRefs,
      },
    })),
  };

  // ProjectShell comes from the projects/[id] layout above this route, same as
  // every other project page; no per-page mount needed.
  return <ShotListDetailClient shotList={serialized} />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ShotListDetailPageScoped(
  ...args: Parameters<typeof ShotListDetailPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    ShotListDetailPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
