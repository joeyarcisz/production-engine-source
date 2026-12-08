import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "@/lib/project-phase";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { notFound } from "next/navigation";
import IssueSeverityChip from "@/components/admin/shoot/IssueSeverityChip";
import SetIssueResolveButton from "@/components/admin/shoot/SetIssueResolveButton";
import { formatAdminDateIso } from "@/lib/dates";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Set issues · Production Engine" };

async function ProjectSetIssuesList({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // PE seam: donor Project.title is Project.name here (module 3).
  const project = await getReadableProject(id, {
    where: { id },
    select: { id: true, name: true, status: true, deletedAt: true },
  });
  if (!project) notFound();
  const readOnly = isWrapReadOnly(project);

  const issues = await prisma.setIssue.findMany({
    where: { projectId: id, project: OPEN_OR_CLOSED_PROJECT_WHERE },
    include: {
      dpr: { select: { id: true, shootDate: true } },
      approvalHold: { select: { id: true, resolvedAt: true } },
    },
    orderBy: { occurredAt: "desc" },
    take: 100,
  });

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Shoot: Set Issues
        </h1>
        <p className="text-xs text-muted mt-1">
          Incident and safety log for this project.
        </p>
      </header>

      {issues.length === 0 ? (
        <EmptyState
          title="No set issues logged yet."
          detail="A set issue is anything that went wrong on the day and needs a written trail: an injury, a near miss, a location dispute, gear damage. Nothing is entered on this page. Issues are logged on the day's DPR, and the serious ones can raise an approval hold that shows in the Hold column here."
          action={{
            label: "Shoot days",
            href: `/app/production/projects/${project.id}/shoot/dprs`,
          }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Severity</th>
                <th scope="col" className="py-2">Title</th>
                <th scope="col" className="py-2">Hold</th>
                <th scope="col" className="py-2">Resolved</th>
                <th scope="col" className="py-2 pr-4">Occurred</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((i) => {
                const activeHold =
                  i.approvalHold !== null && i.approvalHold.resolvedAt === null;
                const resolvedLabel = i.resolvedAt
                  ? formatAdminDateIso(i.resolvedAt)
                  : null;
                return (
                  <tr key={i.id} className="border-b border-card-border hover:bg-white/5">
                    <td className="py-2 px-4">
                      <IssueSeverityChip severity={i.severity} />
                    </td>
                    <td className="py-2 text-steel">{i.title}</td>
                    <td className="py-2">
                      {activeHold ? (
                        <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-red-500/20 text-red-300 whitespace-nowrap">
                          Active hold
                        </span>
                      ) : (
                        <span className="text-xs text-muted">-</span>
                      )}
                    </td>
                    {/* The Resolved cell carries the action while the issue is
                        open, so the row keeps its five columns on a phone. The
                        resolve is also the only way to clear a safety hold. */}
                    <td className="py-2 text-chrome">
                      {resolvedLabel ?? (
                        <SetIssueResolveButton
                          issueId={i.id}
                          hasActiveHold={activeHold}
                          disabled={readOnly}
                        />
                      )}
                    </td>
                    <td className="py-2 text-muted pr-4">
                      {formatAdminDateIso(i.occurredAt)}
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

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProjectSetIssuesListScoped(
  ...args: Parameters<typeof ProjectSetIssuesList>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectSetIssuesList(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
