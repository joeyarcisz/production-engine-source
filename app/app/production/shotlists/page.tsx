import { prisma } from "@/lib/prisma";
import ShotListsPageClient from "./ShotListsPageClient";
import type { ShotListSummary } from "@/lib/production-types";

export const metadata = { title: "Shot lists · Production Engine" };

async function ShotListsPage() {
  // Projected to ShotListSummary below. This was an `include:`, so it read
  // every column of every shot list a workspace had ever built, one or more per
  // project and kept after wrap, to serialize nine of them. Rows stay uncapped
  // because ShotListsPageClient filters and searches across the whole set.
  const shotLists = await prisma.shotList.findMany({
    select: {
      id: true,
      projectId: true,
      scheduleDayId: true,
      title: true,
      sceneNumber: true,
      workflowStatus: true,
      workflowUpdatedAt: true,
      createdAt: true,
      // PE seam: donor Project.title is Project.name here (module 3).
      project: { select: { id: true, name: true } },
      _count: { select: { shots: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const serialized: (ShotListSummary & { project: { id: string; title: string } })[] =
    shotLists.map((sl) => ({
      id: sl.id,
      projectId: sl.projectId,
      scheduleDayId: sl.scheduleDayId,
      title: sl.title,
      sceneNumber: sl.sceneNumber,
      workflowStatus: sl.workflowStatus,
      workflowUpdatedAt: sl.workflowUpdatedAt?.toISOString() ?? null,
      _count: sl._count,
      createdAt: sl.createdAt.toISOString(),
      project: { id: sl.project.id, title: sl.project.name },
    }));

  return <ShotListsPageClient shotLists={serialized} />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ShotListsPageScoped(
  ...args: Parameters<typeof ShotListsPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ShotListsPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
