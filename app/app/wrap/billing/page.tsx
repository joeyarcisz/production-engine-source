import { prisma } from "@/lib/prisma";
import Link from "next/link";
import type { BillingReadinessCheck } from "@/lib/billing-readiness";
import RecheckBillingButton from "@/components/admin/wrap/RecheckBillingButton";
import WrapSiblingNav from "@/components/admin/wrap/WrapSiblingNav";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Ready to bill · Production Engine" };

/**
 * Decision: rather than create a separate cross-project CrossProjectRecheckButton,
 * we reuse RecheckBillingButton directly, it already accepts a `projectId` prop
 * and POSTs to /api/wrap/billing-readiness/check with it, which is exactly the
 * behavior we need on each row of the cross-project queue.
 */

function countsForChecks(checksJson: unknown): {
  attention: number;
  warning: number;
} {
  if (!Array.isArray(checksJson)) return { attention: 0, warning: 0 };
  let attention = 0;
  let warning = 0;
  for (const entry of checksJson) {
    const check = entry as Partial<BillingReadinessCheck>;
    if (check.passed) continue;
    if (check.blocking) {
      attention += 1;
    } else {
      warning += 1;
    }
  }
  return { attention, warning };
}

/**
 * Projects shown at once. The page claims one row per active project, so the
 * honest bound is a number of PROJECTS, and it is read as such below rather
 * than inferred from a pile of snapshots.
 */
const PROJECT_WINDOW = 100;

async function WrapBillingQueue() {
  /*
   * A snapshot is written every time anyone presses Re-check, so one project
   * holds as many of them as it has been checked. This page wants the latest
   * per project, and it used to get there by pulling the two hundred most
   * recent rows and deduping in JavaScript, under a comment that said "Mock
   * data will rarely exceed 200 rows."
   *
   * Real data does. A workspace that re-checked one job two hundred times saw
   * that one job and nothing else: every other project fell out of the window
   * before the dedupe ran, on a page whose entire claim is one row per active
   * project. Nothing said so, and the missing projects looked like projects
   * that had never been checked.
   *
   * Latest-per-project is a question the database answers. groupBy returns one
   * row per project and rides @@index([tenantId, projectId, runAt]); the second
   * read then fetches exactly those snapshots by their own (project, runAt)
   * pair, projected to the columns this table draws.
   */
  const latestRuns = await prisma.billingReadinessSnapshot.groupBy({
    by: ["projectId"],
    where: { project: { deletedAt: null } },
    _max: { runAt: true },
    orderBy: { _max: { runAt: "desc" } },
    take: PROJECT_WINDOW + 1,
  });
  const windowed = latestRuns.length > PROJECT_WINDOW;
  const pairs = latestRuns
    .slice(0, PROJECT_WINDOW)
    .flatMap((run) =>
      run._max.runAt ? [{ projectId: run.projectId, runAt: run._max.runAt }] : [],
    );

  const snapshots = pairs.length
    ? await prisma.billingReadinessSnapshot.findMany({
        where: { OR: pairs },
        select: {
          id: true,
          projectId: true,
          ready: true,
          checksJson: true,
          runByUserId: true,
          runAt: true,
          project: { select: { id: true, name: true } },
        },
        orderBy: { runAt: "desc" },
      })
    : [];

  // Two Re-checks landing in the same millisecond would both match one pair.
  // Rare, and cheaper to collapse here than to make the read exotic.
  const latestByProject = new Map<string, (typeof snapshots)[number]>();
  for (const snap of snapshots) {
    if (!latestByProject.has(snap.projectId)) {
      latestByProject.set(snap.projectId, snap);
    }
  }
  const rows = Array.from(latestByProject.values());

  return (
    <AdminPaperPage width="wide">
      <div className="mb-4 rounded border border-card-border bg-card p-3 text-muted text-sm">
        Every job at once. To check whether one job is ready to bill, open it
        from{" "}
        <Link href="/app/production/projects" className="text-steel hover:underline">
          Projects
        </Link>{" "}
        and use the Wrap tab.
      </div>
      <header className="flex items-center justify-between mb-6 gap-3 flex-wrap">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Ready to Bill
          </h1>
          <p className="text-xs text-muted mt-1">
            The latest ready-to-bill check for each active job. Re-check to refresh.
            {windowed
              ? ` Showing the ${PROJECT_WINDOW} most recently checked projects.`
              : ""}
          </p>
        </div>
        <WrapSiblingNav current="billing" />
      </header>

      {rows.length === 0 ? (
        <EmptyState
          title="No ready-to-bill checks have been run."
          detail="A ready-to-bill check reads one project's budget, actuals, and closeouts and tells you whether it can be invoiced yet. Nothing runs on a schedule, so this page stays empty until someone asks for a check. Re-check on a project's Wrap tab writes the first snapshot, and it also computes that project's actuals summary."
          secondary={{ label: "Actuals", href: "/app/wrap/actualization" }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Project</th>
                <th scope="col" className="py-2">Ready</th>
                <th scope="col" className="py-2 text-right">Needs attention</th>
                <th scope="col" className="py-2 text-right">Warnings</th>
                <th scope="col" className="py-2">Last run</th>
                <th scope="col" className="py-2">Run by</th>
                <th scope="col" className="py-2 pr-4">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((snap) => {
                const { attention, warning } = countsForChecks(snap.checksJson);
                return (
                  <tr
                    key={snap.id}
                    className="border-b border-card-border hover:bg-white/5"
                  >
                    <td className="py-2 px-4">
                      <Link
                        href={`/app/production/projects/${snap.project.id}/wrap`}
                        className="text-steel hover:underline"
                      >
                        {snap.project.name}
                      </Link>
                    </td>
                    <td className="py-2">
                      {snap.ready ? (
                        <span className="text-emerald-300 text-[10px] uppercase tracking-widest">
                          Green
                        </span>
                      ) : (
                        <span className="text-amber-200 text-[10px] uppercase tracking-widest">
                          Needs attention
                        </span>
                      )}
                    </td>
                    <td
                      className={`py-2 text-right ${
                        attention > 0 ? "text-amber-200" : "text-chrome"
                      }`}
                    >
                      {attention}
                    </td>
                    <td
                      className={`py-2 text-right ${
                        warning > 0 ? "text-yellow-300" : "text-chrome"
                      }`}
                    >
                      {warning}
                    </td>
                    <td className="py-2 text-muted text-xs">
                      {snap.runAt.toISOString().slice(0, 16).replace("T", " ")}
                    </td>
                    <td className="py-2 text-chrome text-xs">
                      {snap.runByUserId ? `User ${snap.runByUserId.slice(0, 8)}` : "--"}
                    </td>
                    <td className="py-2 pr-4">
                      <RecheckBillingButton projectId={snap.project.id} />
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

export default async function WrapBillingQueueScoped() {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(WrapBillingQueue);
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
