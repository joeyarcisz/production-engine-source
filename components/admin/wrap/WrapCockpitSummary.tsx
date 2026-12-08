import { prisma } from "@/lib/prisma";
import { compileAgingSnapshot } from "@/lib/collections";
import { wrapCockpitTiles } from "@/lib/admin-empty-state";

interface Props {
  projectId: string;
}

interface TileProps {
  label: string;
  value: string;
  urgent?: boolean;
  positive?: boolean;
}

function Tile({ label, value, urgent = false, positive = false }: TileProps) {
  const valueColor = urgent
    ? "text-red-300"
    : positive
      ? "text-[#3b654d]"
      : "text-steel";
  return (
    <div className="border border-card-border rounded-md p-4 bg-card">
      <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
        {label}
      </h3>
      <p
        className={`mt-2 text-3xl font-[family-name:var(--font-heading)] ${valueColor}`}
      >
        {value}
      </p>
    </div>
  );
}

async function WrapCockpitSummaryBody({ projectId }: Props) {
  const [
    highSeverityOpenIssues,
    allVendorCommitments,
    latestSnapshot,
    agingSnapshot,
  ] = await Promise.all([
    prisma.openIssue.count({
      where: { projectId, status: "open", severity: "high" },
    }),
    prisma.vendorCommitment.findMany({
      where: { projectId, status: { not: "cancelled" } },
      select: {
        id: true,
        closeouts: { select: { state: true } },
      },
    }),
    prisma.billingReadinessSnapshot.findFirst({
      where: { projectId },
      orderBy: { runAt: "desc" },
      select: { ready: true },
    }),
    compileAgingSnapshot({ projectId }),
  ]);

  const unclosedVendors = allVendorCommitments.filter(
    (c) => !c.closeouts.some((closeout) => closeout.state === "closed"),
  ).length;

  // A tile appears when its number says something. On a project that has not
  // wrapped, all four read 0 / 0 / "Not run" / $0, and "Not run" in particular
  // is the absence of a billing readiness check rather than a finding about
  // one. The wrap page below still explains itself and still offers the
  // actions; what goes away is the row of numerals claiming to summarize it.
  const tiles = wrapCockpitTiles({
    highSeverityOpenIssues,
    unclosedVendors,
    billingReady: latestSnapshot ? latestSnapshot.ready : null,
    totalOutstandingCents: agingSnapshot.totalOutstandingCents,
  });
  if (tiles.length === 0) return null;

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map((tile) => (
        <Tile
          key={tile.label}
          label={tile.label}
          value={tile.value}
          urgent={tile.urgent}
          positive={tile.positive}
        />
      ))}
    </div>
  );
}

export default async function WrapCockpitSummary(props: Props) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => WrapCockpitSummaryBody(props));
}
