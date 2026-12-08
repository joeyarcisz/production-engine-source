import { prisma } from "@/lib/prisma";
import Link from "next/link";
import WrapSiblingNav from "@/components/admin/wrap/WrapSiblingNav";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { formatBps, formatCents } from "@/lib/money";

export const metadata = { title: "Actuals · Production Engine" };

// varianceBps is integer BASIS POINTS: 500 bps = 5%, 1000 bps = 10%. Banding
// on the raw bps against 5/10 made everything past 0.10% red.
const GREEN_BAND_BPS = 500;
const YELLOW_BAND_BPS = 1000;

function varianceClass(bps: number): string {
  const abs = Math.abs(bps);
  if (abs < GREEN_BAND_BPS) return "text-emerald-300";
  if (abs < YELLOW_BAND_BPS) return "text-yellow-300";
  return "text-red-300";
}

// ActualizationSummary.*Cents columns are integer cents (lib/actualization-summary.ts).
function formatDollars(value: number): string {
  return formatCents(value);
}

async function WrapActualizationQueue() {
  const summaries = await prisma.actualizationSummary.findMany({
    where: { project: { deletedAt: null } },
    include: {
      project: { select: { id: true, name: true, phase: true } },
    },
    orderBy: { computedAt: "desc" },
    take: 100,
  });

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6 gap-3 flex-wrap">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Actuals
          </h1>
          <p className="text-xs text-muted mt-1">
            Estimate vs actual rollups for active projects, most recently
            computed first.
          </p>
        </div>
        <WrapSiblingNav current="actualization" />
      </header>

      {summaries.length === 0 ? (
        <EmptyState
          title="No actuals summaries yet."
          detail="A summary sets what a project was budgeted against what it actually cost, and it is written as a side effect of the billing readiness check rather than by a button of its own. Run Re-check on a project's Wrap tab and that project's summary appears here."
          action={{ label: "Billing readiness", href: "/app/wrap/billing" }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Project</th>
                <th scope="col" className="py-2 text-right">Estimated</th>
                <th scope="col" className="py-2 text-right">Actual</th>
                <th scope="col" className="py-2 text-right">Variance</th>
                <th scope="col" className="py-2 text-right">Variance %</th>
                <th scope="col" className="py-2 text-right">Material variances</th>
                <th scope="col" className="py-2 pr-4">Computed</th>
              </tr>
            </thead>
            <tbody>
              {summaries.map((s) => {
                const pctClass = varianceClass(s.varianceBps);
                return (
                  <tr
                    key={s.id}
                    className="border-b border-card-border hover:bg-white/5"
                  >
                    <td className="py-2 px-4">
                      <Link
                        href={`/app/production/projects/${s.project.id}/wrap`}
                        className="text-steel hover:underline"
                      >
                        {s.project.name}
                      </Link>
                    </td>
                    <td className="py-2 text-right text-chrome">
                      {formatDollars(s.estimatedTotalCents)}
                    </td>
                    <td className="py-2 text-right text-chrome">
                      {formatDollars(s.actualTotalCents)}
                    </td>
                    <td
                      className={`py-2 text-right ${
                        s.varianceTotalCents > 0
                          ? "text-red-300"
                          : s.varianceTotalCents < 0
                            ? "text-emerald-300"
                            : "text-steel"
                      }`}
                    >
                      {formatDollars(s.varianceTotalCents)}
                    </td>
                    <td className={`py-2 text-right ${pctClass}`}>
                      {formatBps(s.varianceBps)}
                    </td>
                    <td className="py-2 text-right text-chrome">
                      {s.materialVarianceCount}
                    </td>
                    <td className="py-2 text-muted pr-4">
                      {s.computedAt.toISOString().slice(0, 10)}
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

export default async function WrapActualizationQueueScoped() {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(WrapActualizationQueue);
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
