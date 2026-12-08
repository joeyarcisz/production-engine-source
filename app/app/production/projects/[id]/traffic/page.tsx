import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { notFound } from "next/navigation";
import Link from "next/link";
import TrafficCockpitSummary from "@/components/admin/traffic/TrafficCockpitSummary";
import PostSubTabs from "@/components/admin/traffic/PostSubTabs";
import CoverageGapList from "@/components/admin/shoot/CoverageGapList";
import CoverageGapsCollapsible from "@/components/admin/traffic/CoverageGapsCollapsible";
import VersionMatrixGrid from "@/components/admin/traffic/VersionMatrixGrid";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Post · Production Engine" };

async function PostTab({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const project = await getReadableProject(id, {
    where: { id },
    select: { id: true, name: true, status: true, deletedAt: true },
  });
  if (!project) notFound();

  const [shotLists, deliverables] = await Promise.all([
    prisma.shotList.findMany({
      where: { projectId: id },
      select: {
        id: true,
        title: true,
        shots: { select: { id: true, completed: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.deliverable.findMany({
      where: { projectId: id },
      select: {
        id: true,
        title: true,
        _count: { select: { versionVariants: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const totalShots = shotLists.reduce((acc, sl) => acc + sl.shots.length, 0);
  const totalGaps = shotLists.reduce(
    (acc, sl) => acc + sl.shots.filter((s) => !s.completed).length,
    0,
  );

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Post
        </h1>
      </header>

      <PostSubTabs projectId={project.id} activeView="versions" />

      <TrafficCockpitSummary projectId={project.id} />

      <CoverageGapsCollapsible
        totalShots={totalShots}
        totalGaps={totalGaps}
        shotListCount={shotLists.length}
      >
        <div className="flex flex-col gap-3">
          {shotLists.map((sl) => (
            <div key={sl.id} className="flex flex-col gap-2">
              <p className="text-[10px] uppercase tracking-widest text-muted">
                {sl.title}
              </p>
              <CoverageGapList shotListId={sl.id} />
            </div>
          ))}
        </div>
      </CoverageGapsCollapsible>

      {deliverables.length === 0 ? (
        <EmptyState
          title="No deliverables on this project yet."
          detail="A deliverable is one finished asset the client is owed: a hero cut, a cutdown, a stills set. Post hangs everything off them, so versions, QC passes, and rights windows all have nothing to attach to until one exists. Add Deliverable on the project's Budget tab starts the first."
          action={{
            label: "Budget tab",
            href: `/app/production/projects/${project.id}?tab=budget`,
          }}
        />
      ) : (
        <div className="flex flex-col gap-6">
          {deliverables.map((d) => (
            <section
              key={d.id}
              className="border border-card-border rounded-md p-4 bg-card"
            >
              <div className="flex items-center justify-between gap-3 mb-3">
                <div>
                  <h2 className="font-[family-name:var(--font-heading)] text-lg text-steel">
                    {d.title}
                  </h2>
                  <p className="text-[10px] uppercase tracking-widest text-muted">
                    {d._count.versionVariants} version
                    {d._count.versionVariants === 1 ? "" : "s"}
                  </p>
                </div>
                <Link
                  href={`/app/production/projects/${project.id}/traffic/versions/${d.id}`}
                  className="text-[10px] uppercase tracking-widest text-muted hover:text-steel"
                >
                  Open detail
                </Link>
              </div>
              <VersionMatrixGrid deliverableId={d.id} />
            </section>
          ))}
        </div>
      )}
    </AdminPaperPage>
  );
}

export default async function Scoped(...args: Parameters<typeof PostTab>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => PostTab(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
