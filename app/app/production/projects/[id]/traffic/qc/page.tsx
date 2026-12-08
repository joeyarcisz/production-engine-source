import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { notFound } from "next/navigation";
import Link from "next/link";
import PostSubTabs from "@/components/admin/traffic/PostSubTabs";
import RoundKindChip from "@/components/admin/traffic/RoundKindChip";
import QCResultChip from "@/components/admin/traffic/QCResultChip";
import QCPassActions from "@/components/admin/traffic/QCPassActions";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Post QC · Production Engine" };

async function ProjectQCPage({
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

  const qcPasses = await prisma.qCPass.findMany({
    where: { versionVariant: { projectId: id } },
    include: {
      versionVariant: {
        select: {
          id: true,
          label: true,
          status: true,
          deliverable: { select: { id: true, title: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Post: QC
        </h1>
      </header>

      <PostSubTabs projectId={project.id} activeView="qc" />

      {qcPasses.length === 0 ? (
        <EmptyState
          title="No QC passes on this project."
          detail="A QC pass is one person signing off on one version: who checked it, which round, and whether it passed, failed, or passed with notes. Passes are logged on the version itself under Versions, so a project needs a deliverable and a cut on it before there is anything to check."
          action={{
            label: "Versions",
            href: `/app/production/projects/${project.id}/traffic`,
          }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Deliverable</th>
                <th scope="col" className="py-2">Version</th>
                <th scope="col" className="py-2">Round</th>
                <th scope="col" className="py-2">Result</th>
                <th scope="col" className="py-2">Reviewer</th>
                <th scope="col" className="py-2">Completed</th>
                <th scope="col" className="py-2">Created</th>
                <th scope="col" className="py-2 pr-4">Decision</th>
              </tr>
            </thead>
            <tbody>
              {qcPasses.map((p) => {
                const v = p.versionVariant;
                return (
                  <tr
                    key={p.id}
                    className="border-b border-card-border hover:bg-white/5"
                  >
                    <td className="py-2 px-4 text-chrome">
                      {v.deliverable.title}
                    </td>
                    <td className="py-2">
                      <Link
                        href={`/app/production/projects/${project.id}/traffic/versions/${v.deliverable.id}`}
                        className="text-steel hover:underline"
                      >
                        {v.label}
                      </Link>
                    </td>
                    <td className="py-2">
                      <RoundKindChip round={p.round} />
                    </td>
                    <td className="py-2">
                      <QCResultChip result={p.result} />
                    </td>
                    <td className="py-2 text-chrome text-xs">
                      {p.reviewerName ?? p.reviewerUserId ?? ""}
                    </td>
                    <td className="py-2 text-muted">
                      {p.completedAt
                        ? p.completedAt.toISOString().slice(0, 10)
                        : ""}
                    </td>
                    <td className="py-2 text-muted">
                      {p.createdAt.toISOString().slice(0, 10)}
                    </td>
                    <td className="py-2 pr-4">
                      <QCPassActions
                        passId={p.id}
                        result={p.result}
                        checklist={p.checklist}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminPaperPage>
  );
}

export default async function Scoped(...args: Parameters<typeof ProjectQCPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectQCPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
