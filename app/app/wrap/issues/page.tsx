import { prisma } from "@/lib/prisma";
import Link from "next/link";
import type { WrapIssueStatus } from "@prisma/client";
import WrapIssueSeverityChip from "@/components/admin/wrap/WrapIssueSeverityChip";
import WrapIssueStatusChip from "@/components/admin/wrap/WrapIssueStatusChip";
import WrapSiblingNav from "@/components/admin/wrap/WrapSiblingNav";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { ownerLabel, resolveOwnerNames } from "@/lib/owner-user";

export const metadata = { title: "Wrap issues · Production Engine" };

const STATUS_OPTIONS: WrapIssueStatus[] = ["open", "resolved", "deferred"];

function parseStatus(raw: string | undefined): WrapIssueStatus {
  if (raw === "resolved" || raw === "deferred") return raw;
  return "open";
}

async function WrapIssuesQueue({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status: statusParam } = await searchParams;
  const activeStatus = parseStatus(statusParam);

  const issues = await prisma.openIssue.findMany({
    where: {
      status: activeStatus,
      project: { deletedAt: null },
    },
    include: {
      project: { select: { id: true, name: true } },
    },
    orderBy: [{ severity: "desc" }, { createdAt: "desc" }],
    take: 100,
  });

  // One read for the whole page rather than one per row. Owner is an AuthUser
  // id; see lib/owner-user.ts for why it is not a relation.
  const ownerNames = await resolveOwnerNames(
    issues.map((issue) => issue.ownerUserId),
  );

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6 gap-3 flex-wrap">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Wrap Issues
          </h1>
          <p className="text-xs text-muted mt-1">
            Open issues across active projects. Filter by status.
          </p>
        </div>
        <WrapSiblingNav current="issues" />
      </header>

      <section className="mb-4">
        <nav className="flex gap-2 text-[10px] uppercase tracking-widest">
          {STATUS_OPTIONS.map((s) => {
            const active = s === activeStatus;
            return (
              <Link
                key={s}
                href={`/app/wrap/issues?status=${s}`}
                className={`px-3 py-1 rounded border transition-colors ${
                  active
                    ? "bg-steel text-black border-steel"
                    : "bg-transparent text-muted border-card-border hover:text-steel"
                }`}
              >
                {s}
              </Link>
            );
          })}
        </nav>
      </section>

      {issues.length === 0 ? (
        // The status filter always has a value, so "No issues logged" was wrong
        // as often as it was right: issues can exist under the other two tabs.
        <EmptyState
          title={`No ${activeStatus} issues.`}
          detail="An issue is anything holding a project back from closing: a missing vendor invoice, damaged gear, a disputed day. Log one on a project's Wrap tab under Issues, and anything marked high severity is counted on the Wrap landing page until it is resolved."
          action={{ label: "Projects", href: "/app/production/projects" }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Project</th>
                <th scope="col" className="py-2">Title</th>
                <th scope="col" className="py-2">Severity</th>
                <th scope="col" className="py-2">Status</th>
                <th scope="col" className="py-2">Owner</th>
                <th scope="col" className="py-2 pr-4">Created</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((issue) => (
                <tr
                  key={issue.id}
                  className="border-b border-card-border hover:bg-white/5"
                >
                  <td className="py-2 px-4">
                    <Link
                      href={`/app/production/projects/${issue.project.id}/wrap/issues`}
                      className="text-steel hover:underline"
                    >
                      {issue.project.name}
                    </Link>
                  </td>
                  <td className="py-2 text-chrome">{issue.title}</td>
                  <td className="py-2">
                    <WrapIssueSeverityChip severity={issue.severity} />
                  </td>
                  <td className="py-2">
                    <WrapIssueStatusChip status={issue.status} />
                  </td>
                  <td className="py-2 text-chrome">
                    {/* Resolved to the person's name. This cell used to print the
                        word User over the first eight characters of the stored id,
                        a truncation that reads as anything only over an opaque
                        cuid, while the form filling this column asked a producer to
                        type one by hand. */}
                    {issue.ownerUserId
                      ? ownerLabel(issue.ownerUserId, ownerNames)
                      : "Unassigned"}
                  </td>
                  <td className="py-2 text-muted pr-4">
                    {issue.createdAt.toISOString().slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPaperPage>
  );
}

export default async function WrapIssuesQueueScoped(
  ...args: Parameters<typeof WrapIssuesQueue>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => WrapIssuesQueue(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
