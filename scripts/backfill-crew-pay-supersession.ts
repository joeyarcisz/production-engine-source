/**
 * One-off backfill: apply lib/crew-pay-supersession.ts to ledger rows written
 * before that rule existed.
 *
 * WHY THIS EXISTS. syncCrewPaySupersession() has run on every write since it
 * shipped (recordBookingCommitment, the roster-paid and crew-bill-paid
 * writers), so any (project, crew member) pair touched since then already
 * carries a correct voidedAt/voidReason state. Rows written before that date
 * were never re-asserted: a crew member paid through both the roster line and
 * a crew bill, or paid at all with a live booking commitment still standing,
 * can be double-counted in EFC and the burn report exactly as
 * tests/platform/crew-pay-counts-once.test.ts describes, and nothing after
 * the rule shipped will touch that pair again because nothing writes to it
 * again.
 *
 * WHAT IT DOES. syncCrewPaySupersession(projectId, crewMemberId, client) is
 * the only thing that changes a row, and it is idempotent: this script's job
 * is only to find every (tenantId, projectId, crewMemberId) triple the rule
 * could still have something to say about, and call it once per triple inside
 * a transaction. It never re-implements the voiding logic, never sets
 * voidedAt or voidReason itself, and never touches an amount.
 *
 * WHICH TRIPLES. Only a pair with a live (voidedAt null) paid row can have
 * anything to change: the rule only voids a booking's committed row or a
 * roster line's paid row in favor of a bill or a roster paid mark, and it
 * needs one of those to be live to have a reason to. So the candidate set is
 * every live "crew_invoice"/paid row (crew member from CrewInvoice) and every
 * live "project_crew"/paid row (crew member from ProjectCrew), deduplicated
 * by (tenantId, projectId, crewMemberId).
 *
 *   tsx scripts/backfill-crew-pay-supersession.ts [--tenant <id>] [--yes]
 *
 * Dry run by default: it reports what would change and writes nothing. Pass
 * --yes to apply. --tenant restricts the candidate enumeration to one
 * workspace.
 */
import { prisma, prismaUnsafe } from "../lib/prisma";
import { withTenant } from "../lib/tenant-context";
import { syncCrewPaySupersession } from "../lib/crew-pay-supersession";

export interface BackfillReport {
  applied: boolean;
  pairsChecked: number;
  pairsChanged: number;
  rowsVoided: number;
  committedCentsRemoved: number;
  paidCentsRemoved: number;
  changes: Array<{
    tenantId: string;
    projectId: string;
    crewMemberId: string;
    voided: Array<{
      id: string;
      sourceType: string;
      lifecycleStage: string;
      amountCents: number;
    }>;
  }>;
}

interface CandidatePair {
  tenantId: string;
  projectId: string;
  crewMemberId: string;
}

/** Sentinel thrown to unwind a dry-run transaction after capturing its diff. */
class DryRunAbort extends Error {}

/**
 * Every (tenantId, projectId, crewMemberId) with a live paid row the rule can
 * still act on, deduplicated. Cross-tenant by design: this is the one-off
 * sweep, not application code, and prismaUnsafe is the documented tool for it
 * (scripts/ is allowlisted by scripts/check-tenancy.mjs).
 */
async function findCandidatePairs(tenantId?: string): Promise<CandidatePair[]> {
  const tenantFilter = tenantId ? { tenantId } : {};

  const [billPaidRows, rosterPaidRows] = await Promise.all([
    prismaUnsafe.commitmentLedgerEntry.findMany({
      where: {
        ...tenantFilter,
        sourceType: "crew_invoice",
        lifecycleStage: "paid",
        voidedAt: null,
      },
      select: {
        tenantId: true,
        projectId: true,
        crewInvoice: { select: { crewMemberId: true } },
      },
    }),
    prismaUnsafe.commitmentLedgerEntry.findMany({
      where: {
        ...tenantFilter,
        sourceType: "project_crew",
        lifecycleStage: "paid",
        voidedAt: null,
      },
      select: {
        tenantId: true,
        projectId: true,
        projectCrew: { select: { crewMemberId: true } },
      },
    }),
  ]);

  const seen = new Map<string, CandidatePair>();
  for (const row of billPaidRows) {
    const crewMemberId = row.crewInvoice?.crewMemberId;
    if (!crewMemberId) continue;
    const key = `${row.tenantId}::${row.projectId}::${crewMemberId}`;
    seen.set(key, { tenantId: row.tenantId, projectId: row.projectId, crewMemberId });
  }
  for (const row of rosterPaidRows) {
    const crewMemberId = row.projectCrew?.crewMemberId;
    if (!crewMemberId) continue;
    const key = `${row.tenantId}::${row.projectId}::${crewMemberId}`;
    seen.set(key, { tenantId: row.tenantId, projectId: row.projectId, crewMemberId });
  }

  return [...seen.values()];
}

type LedgerRowSnapshot = {
  id: string;
  sourceType: string;
  lifecycleStage: string;
  amountCents: number;
  voidedAt: Date | null;
};

/**
 * Apply (or dry-run) the rule for one pair. Runs inside withTenant so
 * syncCrewPaySupersession's requireTenant() resolves, and inside
 * prisma.$transaction so the before/sync/after read is one atomic step. A
 * dry run throws DryRunAbort after capturing the diff, which rolls the
 * transaction back; nothing else is caught.
 */
async function processPair(
  pair: CandidatePair,
  apply: boolean,
): Promise<BackfillReport["changes"][number] | null> {
  return withTenant(
    { tenantId: pair.tenantId, writable: true, userId: "backfill-script" },
    async () => {
      let captured: BackfillReport["changes"][number] | null = null;
      try {
        await prisma.$transaction(async (tx) => {
          const [bookings, rosterRows] = await Promise.all([
            tx.booking.findMany({
              where: { projectId: pair.projectId, crewMemberId: pair.crewMemberId },
              select: { id: true },
            }),
            tx.projectCrew.findMany({
              where: { projectId: pair.projectId, crewMemberId: pair.crewMemberId },
              select: { id: true },
            }),
          ]);
          const bookingIds = bookings.map((b) => b.id);
          const rosterIds = rosterRows.map((r) => r.id);

          const before: LedgerRowSnapshot[] = await tx.commitmentLedgerEntry.findMany({
            where: {
              projectId: pair.projectId,
              voidedAt: null,
              OR: [
                { sourceType: "booking", lifecycleStage: "committed", sourceId: { in: bookingIds } },
                { sourceType: "project_crew", lifecycleStage: "paid", sourceId: { in: rosterIds } },
              ],
            },
            select: { id: true, sourceType: true, lifecycleStage: true, amountCents: true, voidedAt: true },
          });

          await syncCrewPaySupersession(pair.projectId, pair.crewMemberId, tx);

          const afterIds = before.map((row) => row.id);
          const after = afterIds.length
            ? await tx.commitmentLedgerEntry.findMany({
                where: { id: { in: afterIds } },
                select: { id: true, voidedAt: true },
              })
            : [];
          const afterVoided = new Set(
            after.filter((row) => row.voidedAt !== null).map((row) => row.id),
          );

          const voided = before
            .filter((row) => afterVoided.has(row.id))
            .map((row) => ({
              id: row.id,
              sourceType: row.sourceType,
              lifecycleStage: row.lifecycleStage,
              amountCents: row.amountCents,
            }));

          if (voided.length > 0) {
            captured = {
              tenantId: pair.tenantId,
              projectId: pair.projectId,
              crewMemberId: pair.crewMemberId,
              voided,
            };
          }

          if (!apply) throw new DryRunAbort();
        });
      } catch (error) {
        if (!(error instanceof DryRunAbort)) throw error;
      }
      return captured;
    },
  );
}

export async function backfillCrewPaySupersession(opts: {
  apply: boolean;
  tenantId?: string;
}): Promise<BackfillReport> {
  const pairs = await findCandidatePairs(opts.tenantId);

  const report: BackfillReport = {
    applied: opts.apply,
    pairsChecked: pairs.length,
    pairsChanged: 0,
    rowsVoided: 0,
    committedCentsRemoved: 0,
    paidCentsRemoved: 0,
    changes: [],
  };

  for (const pair of pairs) {
    const change = await processPair(pair, opts.apply);
    if (!change) continue;
    report.pairsChanged += 1;
    report.changes.push(change);
    for (const row of change.voided) {
      report.rowsVoided += 1;
      if (row.sourceType === "booking") {
        report.committedCentsRemoved += row.amountCents;
      } else {
        report.paidCentsRemoved += row.amountCents;
      }
    }
  }

  return report;
}

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

/** Database host and name only, never the password or full connection string. */
function targetDatabaseLabel(): string {
  const raw = process.env.POSTGRES_PRISMA_URL;
  if (!raw) return "(POSTGRES_PRISMA_URL not set)";
  try {
    const url = new URL(raw);
    const database = url.pathname.replace(/^\//, "") || "(default)";
    return `${url.hostname}/${database}`;
  } catch {
    return "(unparseable POSTGRES_PRISMA_URL)";
  }
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--yes");
  const tenantId = arg("tenant") ?? undefined;

  console.log(`Target database: ${targetDatabaseLabel()}`);
  const report = await backfillCrewPaySupersession({ apply, tenantId });
  console.log(JSON.stringify(report, null, 2));

  if (apply) {
    console.log(
      `APPLIED: ${report.pairsChanged} of ${report.pairsChecked} pair(s) changed, ` +
        `${report.rowsVoided} row(s) voided.`,
    );
  } else {
    console.log(
      `DRY RUN (nothing written, rerun with --yes to apply): ${report.pairsChanged} of ` +
        `${report.pairsChecked} pair(s) would change, ${report.rowsVoided} row(s) would void.`,
    );
  }
}

// Only run the CLI when invoked directly, so importing this module (tests)
// does not trigger it.
if (process.argv[1]?.endsWith("backfill-crew-pay-supersession.ts")) {
  main()
    .catch((error) => {
      console.error(error);
      process.exit(1);
    })
    .finally(() => prismaUnsafe.$disconnect());
}
