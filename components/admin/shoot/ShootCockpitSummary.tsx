import { runPageInTenantScope } from "@/lib/page-tenant";
import { prisma } from "@/lib/prisma";

interface Props {
  projectId: string;
}

interface TileProps {
  label: string;
  value: string;
  urgent?: boolean;
}

function Tile({ label, value, urgent = false }: TileProps) {
  const valueColor = urgent ? "text-red-300" : "text-steel";
  return (
    <div className="border border-card-border rounded-md p-4 bg-card">
      <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
        {label}
      </h3>
      <p className={`mt-2 text-3xl font-[family-name:var(--font-heading)] ${valueColor}`}>
        {value}
      </p>
    </div>
  );
}

async function ShootCockpitSummaryInner({ projectId }: Props) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [activeDPRs, openIssues, todaysHotCosts, safetyHolds] = await Promise.all([
    prisma.dailyProductionReport.count({
      where: { projectId, status: "in_progress" },
    }),
    prisma.setIssue.count({
      where: { projectId, resolvedAt: null },
    }),
    prisma.hotCostEntry.aggregate({
      where: { projectId, occurredAt: { gte: startOfToday } },
      // PE seam (C2): twin column is integer cents.
      _sum: { amountCents: true },
    }),
    prisma.approvalHold.count({
      where: { projectId, resolvedAt: null, setIssue: { isNot: null } },
    }),
  ]);

  // PE seam (C2): cents -> dollars exactly once for display.
  const hotCostSum = (todaysHotCosts._sum.amountCents ?? 0) / 100;
  const hotCostDisplay =
    hotCostSum > 0
      ? new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
        }).format(hotCostSum)
      : "$0.00";

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Tile label="Active DPRs" value={activeDPRs.toString()} urgent={false} />
      <Tile label="Open issues" value={openIssues.toString()} urgent={openIssues > 0} />
      <Tile label="Hot costs today" value={hotCostDisplay} urgent={hotCostSum > 0} />
      <Tile
        label="Safety holds"
        value={safetyHolds.toString()}
        urgent={safetyHolds > 0}
      />
    </div>
  );
}


// PE seam: this nested async RSC is rendered by a scoped page but
// AFTER the page body's runPageInTenantScope has unwound (React renders
// nested async server components in a later pass), so it must enter the
// tenant scope itself before its scoped Prisma reads.
export default async function ShootCockpitSummary(props: Props) {
  return runPageInTenantScope(() => ShootCockpitSummaryInner(props));
}
