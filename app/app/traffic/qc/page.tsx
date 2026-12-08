import { prisma } from "@/lib/prisma";
import Link from "next/link";
import RoundKindChip from "@/components/admin/traffic/RoundKindChip";
import QCResultChip from "@/components/admin/traffic/QCResultChip";
import QCPassActions from "@/components/admin/traffic/QCPassActions";
import { TrafficNav } from "@/components/admin/traffic/TrafficUi";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Post QC · Production Engine" };

async function QCQueue() {
  const qcPasses = await prisma.qCPass.findMany({
    where: {
      versionVariant: { project: { deletedAt: null } },
      result: { in: ["pending", "failed"] },
    },
    include: {
      versionVariant: {
        select: {
          id: true,
          label: true,
          status: true,
          deliverable: { select: { id: true, title: true } },
          project: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            QC
          </h1>
          <p className="text-xs text-muted mt-1">
            Open and failed QC passes across active projects.
          </p>
        </div>
        <TrafficNav current="qc" />
      </header>

      {qcPasses.length === 0 ? (
        <EmptyState
          title="No QC passes are open."
          detail="A QC pass is one recorded check on one version: who reviewed it, against which spec, and whether it passed or came back with notes. Open a pass from a deliverable's version page, reached from a project's Post page, and anything still pending is listed here."
          action={{ label: "Projects", href: "/app/production/projects" }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Project</th>
                <th scope="col" className="py-2">Deliverable</th>
                <th scope="col" className="py-2">Version</th>
                <th scope="col" className="py-2">Round</th>
                <th scope="col" className="py-2">Result</th>
                <th scope="col" className="py-2">Reviewer</th>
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
                    <td className="py-2 px-4">
                      <Link
                        href={`/app/production/projects/${v.project.id}/traffic/qc`}
                        className="text-steel hover:underline"
                      >
                        {v.project.name}
                      </Link>
                    </td>
                    <td className="py-2 text-chrome">{v.deliverable.title}</td>
                    <td className="py-2">
                      <Link
                        href={`/app/production/projects/${v.project.id}/traffic/versions/${v.deliverable.id}`}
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

      {/* v2: completed QC archive view */}
    </AdminPaperPage>
  );
}

export default async function Scoped(...args: Parameters<typeof QCQueue>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => QCQueue(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
