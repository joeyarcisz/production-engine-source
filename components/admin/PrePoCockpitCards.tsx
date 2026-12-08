import { prisma } from "@/lib/prisma";
import {
  isStartworkComplete,
  loadStartworkRoster,
} from "@/lib/pre-pro/startwork-roster";

function Tile({
  label,
  count,
  urgent,
  display,
}: {
  label: string;
  count: number;
  urgent: boolean;
  /**
   * Overrides the rendered number when a bare `0` would read as an all-clear
   * the data does not support. Zero renders only when zero answers the
   * producer's question. "COIs outstanding 0" on a project where nobody has
   * requested a COI answers a different question.
   */
  display?: string;
}) {
  const color =
    count === 0 ? "text-steel" : urgent ? "text-red-300" : "text-[#8a6228]";
  return (
    <div className="rounded-md border border-card-border bg-card p-4">
      <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
        {label}
      </h3>
      <p
        className={`mt-2 font-[family-name:var(--font-heading)] ${color} ${
          display ? "text-base text-muted" : "text-3xl"
        }`}
      >
        {display ?? count}
      </p>
    </div>
  );
}

async function PrePoCockpitCardsBody({
  projectId,
}: {
  projectId: string;
}) {
  const now = new Date();
  const sevenDaysOut = new Date(now.getTime() + 7 * 86_400_000);
  const [
    project,
    roster,
    pendingHolds,
    pendingPermits,
    coiRequests,
    coiRequestsSatisfied,
  ] = await Promise.all([
      prisma.project.findFirst({
        where: { id: projectId },
        select: { startDate: true },
      }),
      // Same rule the startwork page reads, so the tile and the page can
      // never disagree about who owes paperwork. This used to be its own
      // query that looked only at `resourceId`, which drops any booking
      // written through the typed `crewMemberId` FK.
      loadStartworkRoster(projectId),
      prisma.hold.count({ where: { projectId, status: "pending" } }),
      prisma.permit.count({ where: { projectId, approvedAt: null } }),
      // Every insurance request on the project.
      prisma.insuranceRequest.count({ where: { projectId } }),
      // Requests that have a certificate or endorsement in hand.
      prisma.insuranceRequest.count({
        where: {
          projectId,
          records: {
            some: {
              status: { in: ["certificate_received", "endorsement_issued"] },
            },
          },
        },
      }),
    ]);

  // Outstanding means "requested and still not covered". The old query counted
  // COIRecord rows in REQUESTED/DRAFT, which read 0 for a request that had no
  // certificate at all: the most outstanding state there is.
  const outstandingCOIs = coiRequests - coiRequestsSatisfied;
  const incompleteStartwork = roster.filter(
    (row) => !isStartworkComplete(row),
  ).length;
  const urgent = Boolean(
    project?.startDate && project.startDate <= sevenDaysOut,
  );
  const tiles: { label: string; count: number; display?: string }[] = [
    { label: "Start paperwork incomplete", count: incompleteStartwork },
    { label: "Permits pending", count: pendingPermits },
    {
      label: "COIs outstanding",
      count: outstandingCOIs,
      display: coiRequests === 0 ? "None requested" : undefined,
    },
    { label: "Holds unconfirmed", count: pendingHolds },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map((tile) => (
        <Tile key={tile.label} {...tile} urgent={urgent && tile.count > 0} />
      ))}
    </div>
  );
}

export default async function PrePoCockpitCards(
  ...args: Parameters<typeof PrePoCockpitCardsBody>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => PrePoCockpitCardsBody(...args));
}
