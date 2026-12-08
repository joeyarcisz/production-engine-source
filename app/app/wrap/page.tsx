import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { compileAgingSnapshot } from "@/lib/collections";
import { formatCents } from "@/lib/money";
import { formatAdminDate } from "@/lib/dates";
import WrapSiblingNav from "@/components/admin/wrap/WrapSiblingNav";
import { AdminPaperPage, AdminPaperHeader } from "@/components/admin/AdminPaper";

export const metadata = { title: "Wrap · Production Engine" };

/**
 * Wrap answers one question: which jobs cannot close yet, and why.
 *
 * It used to answer it with four cards counting the whole workspace. On a new
 * workspace that read "0", "0", "0 / 0" and a receivable, in 3xl type, above a
 * screen of nothing. Four numbers with no object attached are not a state, and
 * the count that matters to a producer is never "how many issues exist" but
 * "which job is stuck and on what". So the counts moved into the row of the job
 * they belong to, where they can be read across and compared.
 *
 * What is left at workspace scale is money, which genuinely has no project
 * attached: a job that leaves wrap still owes what it owes. That one figure is
 * the only thing on the page set large, and only when it is not zero.
 */

const WRAP_ROW_LIMIT = 25;

type WrapRow = {
  id: string;
  name: string;
  updatedAt: Date;
  issues: number;
  vendors: number;
  billing: "ready" | "not_ready" | null;
  outstandingCents: number;
};

/** A blocker is a count of a named thing, so the chip says both. */
function BlockingCell({ row }: { row: WrapRow }) {
  if (row.issues === 0 && row.vendors === 0) {
    return <span className="status-chip status-chip--idle">Clear</span>;
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      {row.issues > 0 ? (
        <span className="status-chip status-chip--alert">
          {row.issues} issue{row.issues === 1 ? "" : "s"}
        </span>
      ) : null}
      {row.vendors > 0 ? (
        <span className="status-chip status-chip--alert">
          {row.vendors} vendor{row.vendors === 1 ? "" : "s"}
        </span>
      ) : null}
    </span>
  );
}

function BillingCell({ billing }: { billing: WrapRow["billing"] }) {
  if (billing === null) {
    return <span className="status-chip status-chip--idle">Not checked</span>;
  }
  return billing === "ready" ? (
    <span className="status-chip status-chip--ok">Ready</span>
  ) : (
    <span className="status-chip status-chip--alert">Not ready</span>
  );
}

function JobsLedger({ rows }: { rows: WrapRow[] }) {
  return (
    <div className="dashboard-card">
      <div className="overflow-x-auto">
        <table className="ledger">
          <caption className="sr-only">Jobs currently in wrap</caption>
          <thead>
            <tr>
              <th scope="col">Job</th>
              <th scope="col" className="ledger-hug">
                Blocking close
              </th>
              <th scope="col" className="ledger-hug hidden sm:table-cell">
                Billing
              </th>
              <th scope="col" className="ledger-hug text-right">
                Outstanding
              </th>
              <th scope="col" className="ledger-hug hidden md:table-cell">
                Last activity
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <Link
                    href={`/app/production/projects/${row.id}/wrap`}
                    className="ledger-subject"
                  >
                    {row.name}
                  </Link>
                  {/* Billing falls away on a narrow screen. It comes back
                      here rather than disappearing, because "not ready" is a
                      reason to open the row. */}
                  <span className="mt-1 block sm:hidden">
                    <BillingCell billing={row.billing} />
                  </span>
                </td>
                <td>
                  <BlockingCell row={row} />
                </td>
                <td className="hidden sm:table-cell">
                  <BillingCell billing={row.billing} />
                </td>
                <td className="text-right">
                  {row.outstandingCents > 0 ? (
                    <span className="ledger-figure">
                      {formatCents(row.outstandingCents)}
                    </span>
                  ) : (
                    <span className="ledger-figure ledger-figure--quiet">
                      Settled
                    </span>
                  )}
                </td>
                <td className="hidden md:table-cell">
                  <span className="ledger-meta">
                    {formatAdminDate(row.updatedAt)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function WrapLanding() {
  const [projectsNearWrap, recentlyClosed, agingSnapshot] = await Promise.all([
    prisma.project.findMany({
      where: { phase: "wrap", deletedAt: null },
      select: { id: true, name: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: WRAP_ROW_LIMIT,
    }),
    // No deletedAt filter: POST /api/wrap/projects/[id]/close stamps
    // deletedAt with closedAt so a finished job leaves every active list, and
    // this list is where it is still meant to show. A job moved to "closed"
    // from the phase picker keeps deletedAt null and shows here too.
    prisma.project.findMany({
      where: { phase: "closed" },
      select: { id: true, name: true, closedAt: true, updatedAt: true },
      orderBy: [{ closedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
      take: 8,
    }),
    // Workspace-wide on purpose. A job that leaves wrap still owes what it
    // owes, so this figure belongs to the workspace and not to any row below.
    compileAgingSnapshot(),
  ]);

  const wrapIds = projectsNearWrap.map((p) => p.id);
  const [issueCounts, vendorCloseouts, readiness, outstandingByProject] =
    await Promise.all([
      wrapIds.length === 0
        ? []
        : prisma.openIssue.groupBy({
            by: ["projectId"],
            where: { status: "open", severity: "high", projectId: { in: wrapIds } },
            _count: { _all: true },
          }),
      wrapIds.length === 0
        ? []
        : prisma.vendorCloseout.findMany({
            where: {
              state: { not: "closed" },
              vendorCommitment: { projectId: { in: wrapIds } },
            },
            select: { vendorCommitment: { select: { projectId: true } } },
          }),
      wrapIds.length === 0
        ? []
        : prisma.billingReadinessSnapshot.findMany({
            where: { projectId: { in: wrapIds } },
            select: { projectId: true, ready: true, runAt: true },
            orderBy: { runAt: "desc" },
          }),
      wrapIds.length === 0
        ? []
        : prisma.collectionNote.groupBy({
            by: ["projectId"],
            where: {
              projectId: { in: wrapIds },
              stage: { notIn: ["paid", "written_off"] },
            },
            _sum: { amountOutstandingCents: true },
          }),
    ]);

  const issuesBy = new Map(issueCounts.map((r) => [r.projectId, r._count._all]));
  const vendorsBy = new Map<string, number>();
  for (const row of vendorCloseouts) {
    const id = row.vendorCommitment.projectId;
    vendorsBy.set(id, (vendorsBy.get(id) ?? 0) + 1);
  }
  // Ordered newest first, so the first entry for a project is its latest run.
  const readinessBy = new Map<string, boolean>();
  for (const row of readiness) {
    if (!readinessBy.has(row.projectId)) readinessBy.set(row.projectId, row.ready);
  }
  const outstandingBy = new Map(
    outstandingByProject.map((r) => [r.projectId, r._sum.amountOutstandingCents ?? 0]),
  );

  const rows: WrapRow[] = projectsNearWrap.map((p) => {
    const ready = readinessBy.get(p.id);
    return {
      id: p.id,
      name: p.name,
      updatedAt: p.updatedAt,
      issues: issuesBy.get(p.id) ?? 0,
      vendors: vendorsBy.get(p.id) ?? 0,
      billing: ready === undefined ? null : ready ? "ready" : "not_ready",
      outstandingCents: outstandingBy.get(p.id) ?? 0,
    };
  });

  const blocked = rows.filter(
    (r) => r.issues > 0 || r.vendors > 0 || r.billing === "not_ready",
  ).length;
  const outstandingCents = agingSnapshot.totalOutstandingCents;

  return (
    <AdminPaperPage width="table">
      <AdminPaperHeader
        title="Wrap"
        meta={
          rows.length > 0
            ? `${rows.length} job${rows.length === 1 ? "" : "s"} in wrap`
            : undefined
        }
        action={
          outstandingCents > 0 ? (
            <Link
              href="/app/wrap/collections"
              className="rounded bg-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white"
            >
              Chase payment
            </Link>
          ) : undefined
        }
      />

      <div className="-mt-1">
        <WrapSiblingNav current="wrap" />
      </div>

      {/* The receivable, and only when there is one. A five-figure sum set
          large is the page reporting its subject; the same treatment on $0.00
          is decoration, and a workspace on its first day would get nothing but
          decoration. */}
      {outstandingCents > 0 ? (
        <div className="dashboard-card">
          <div className="flex flex-wrap items-end gap-x-12 gap-y-5 px-4 py-4 sm:px-5">
            <div className="min-w-0">
              <span className="paper-label">Still owed to you</span>
              <span className="paper-headline-figure mt-1.5">
                {formatCents(outstandingCents)}
              </span>
              <span className="ledger-support mt-1.5 block">
                Across every job, including the ones already closed.
              </span>
            </div>
            {rows.length > 0 ? (
              <dl className="flex gap-x-10 self-stretch border-l border-card-border pl-8 sm:ml-auto sm:pl-10">
                <div>
                  <dt className="paper-label">In wrap</dt>
                  <dd className="ledger-figure mt-1.5">{rows.length}</dd>
                </div>
                <div>
                  <dt className="paper-label">Blocked</dt>
                  <dd
                    className={`mt-1.5 ${
                      blocked > 0 ? "ledger-figure text-red-400" : "ledger-figure"
                    }`}
                  >
                    {blocked}
                  </dd>
                </div>
              </dl>
            ) : null}
          </div>
        </div>
      ) : null}

      {rows.length > 0 ? (
        <JobsLedger rows={rows} />
      ) : (
        /* What is empty, why it matters, what to do next. */
        <div className="border-t border-card-border pt-5">
          <p className="max-w-2xl text-sm leading-relaxed text-chrome">
            No job is in wrap. A job lands here when its phase is set to Wrap,
            which is the cue to close out vendors, check it is ready to bill, and
            chase what is owed.
          </p>
          <Link
            href="/app/production/projects"
            className="mt-3 inline-block text-sm text-steel hover:underline"
          >
            Open projects
          </Link>
        </div>
      )}

      {recentlyClosed.length > 0 ? (
        /* Finished work fills up behind you, so it reads as a list of names and
           dates rather than a second table with its own headers competing with
           the ledger above. */
        <section className="border-t border-card-border pt-5">
          <h2 className="paper-label">Recently closed</h2>
          <ul className="mt-3 space-y-2">
            {recentlyClosed.map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline gap-x-3">
                <Link
                  href={`/app/production/projects/${p.id}/wrap`}
                  className="text-sm text-steel hover:underline"
                >
                  {p.name}
                </Link>
                <span className="ledger-meta">{formatAdminDate(p.closedAt ?? p.updatedAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </AdminPaperPage>
  );
}

export default async function WrapLandingScoped() {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(WrapLanding);
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
