import { prisma } from "@/lib/prisma";
import { EmptyState } from "@/components/app/EmptyState";
import { ownerLabel, resolveOwnerNames } from "@/lib/owner-user";
import { formatAdminDateIso } from "@/lib/dates";
import WrapIssueSeverityChip from "./WrapIssueSeverityChip";
import WrapIssueStatusChip from "./WrapIssueStatusChip";
import ResolveIssueButton from "./ResolveIssueButton";

interface Props {
  projectId: string;
}

// The workspace's calendar day, not the UTC one. This component is rendered
// after the issues page's scope has unwound, so it re-enters its own through
// runPageInTenantScope below, which stamps the zone formatAdminDateIso reads.
function formatShortDate(date: Date): string {
  return formatAdminDateIso(date);
}

async function WrapIssuesListBody({ projectId }: Props) {
  const issues = await prisma.openIssue.findMany({
    where: { projectId },
    include: {
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 200,
  });

  // One read for the whole list rather than one per row. Owner is an AuthUser
  // id; see lib/owner-user.ts for why it is not a relation.
  const ownerNames = await resolveOwnerNames(
    issues.map((issue) => issue.ownerUserId),
  );

  if (issues.length === 0) {
    return (
      <div className="border border-card-border rounded-md p-4 bg-card">
        <EmptyState
          title="No open issues for this project."
          detail="An issue is anything unfinished that should be settled before the project bills: a missing release, damaged gear, an unpaid vendor. Open one with the form above and it stays in this log, with its severity and owner, until somebody resolves it."
        />
      </div>
    );
  }

  return (
    <div className="border border-card-border rounded-md bg-card overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-card-border">
            <th scope="col" className="py-2 px-3 text-left text-muted uppercase tracking-widest text-[10px]">
              Title
            </th>
            <th scope="col" className="py-2 px-3 text-left text-muted uppercase tracking-widest text-[10px]">
              Severity
            </th>
            <th scope="col" className="py-2 px-3 text-left text-muted uppercase tracking-widest text-[10px]">
              Status
            </th>
            <th scope="col" className="py-2 px-3 text-left text-muted uppercase tracking-widest text-[10px]">
              Owner
            </th>
            <th scope="col" className="py-2 px-3 text-left text-muted uppercase tracking-widest text-[10px]">
              Created
            </th>
            <th scope="col" className="py-2 px-3 text-right text-muted uppercase tracking-widest text-[10px]">
              Action
            </th>
          </tr>
        </thead>
        <tbody>
          {issues.map((issue) => (
            <tr key={issue.id} className="border-b border-card-border">
              <td className="py-2 px-3 text-steel">{issue.title}</td>
              <td className="py-2 px-3">
                <WrapIssueSeverityChip severity={issue.severity} />
              </td>
              <td className="py-2 px-3">
                <WrapIssueStatusChip status={issue.status} />
              </td>
              <td className="py-2 px-3 text-chrome">
                {/* Resolved to the person's name. This cell used to print the
                    word User over the first eight characters of the stored id,
                    a truncation that reads as anything only over an opaque
                    cuid, while the form filling this column asked a producer to
                    type one by hand. */}
                {issue.ownerUserId
                  ? ownerLabel(issue.ownerUserId, ownerNames)
                  : "Unassigned"}
              </td>
              <td className="py-2 px-3 text-muted">
                {formatShortDate(issue.createdAt)}
              </td>
              <td className="py-2 px-3 text-right">
                {issue.status === "open" ? (
                  <ResolveIssueButton issueId={issue.id} />
                ) : (
                  <span className="text-[10px] uppercase tracking-widest text-muted">
                    -
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function WrapIssuesList(props: Props) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => WrapIssuesListBody(props));
}
