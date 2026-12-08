import { prisma } from "./prisma";
import { COMMAND_QUESTIONS } from "./day-design";
import { lineGrandTotalCents } from "./budget-utils";

export interface CommandCardAnswer {
  key: string;
  question: string;
  answer: string;
  details: Record<string, unknown>;
}

export interface CommandCardResult {
  projectId: string;
  dprId: string | null;
  compiledAt: string;
  answers: CommandCardAnswer[];
}

export function commandCardForecastCents(
  lines: Array<{
    unitRateCents: number;
    quantity: number | { toString(): string };
    days: number | { toString(): string };
    overtimeRateCents: number;
    overtimeHours: number | { toString(): string };
    markupBps: number;
    actualCents: number | null;
  }>,
): number {
  return lines.reduce(
    (sum, line) => sum + (line.actualCents ?? lineGrandTotalCents(line)),
    0,
  );
}

export async function compileDailyCommandCard(
  projectId: string,
  dprId?: string,
): Promise<CommandCardResult> {
  // Resolve target DPR: explicit, or most recent for the project
  // PE seam: scoped bare-id lookup (findFirst, not findUnique).
  const dpr = dprId
    ? await prisma.dailyProductionReport.findFirst({ where: { id: dprId } })
    : await prisma.dailyProductionReport.findFirst({
        where: { projectId },
        orderBy: { shootDate: "desc" },
      });

  const [openOverages, ledgerToday, projectBudget, openIssues] =
    await Promise.all([
      prisma.overageRequest.count({ where: { projectId, resolvedAt: null } }),
      dpr
        ? prisma.commitmentLedgerEntry.aggregate({
            where: {
              projectId,
              occurredAt: {
                gte: new Date(new Date(dpr.shootDate).setHours(0, 0, 0, 0)),
                lte: new Date(
                  new Date(dpr.shootDate).setHours(23, 59, 59, 999),
                ),
              },
              lifecycleStage: "committed",
              voidedAt: null,
            },
            _sum: { amountCents: true },
          })
        : Promise.resolve({ _sum: { amountCents: 0 } }),
      prisma.projectBudget.findFirst({
        where: { projectId },
        select: {
          internalBudgetCents: true,
          lineItems: {
            select: {
              unitRateCents: true,
              quantity: true,
              days: true,
              overtimeRateCents: true,
              overtimeHours: true,
              markupBps: true,
              actualCents: true,
            },
          },
        },
      }),
      prisma.setIssue.findMany({
        where: {
          projectId,
          resolvedAt: null,
          severity: { in: ["warning", "safety_critical"] },
        },
        select: { id: true, title: true, severity: true },
      }),
    ]);
  // Approval-chain models are not present in the current schema.
  const pendingApprovals: number = 0;
  const todaysSpendCents = ledgerToday._sum.amountCents ?? 0;
  const forecastCents = commandCardForecastCents(
    projectBudget?.lineItems ?? [],
  );
  const efcVarianceCents =
    projectBudget?.internalBudgetCents == null
      ? 0
      : forecastCents - projectBudget.internalBudgetCents;

  // Answer 1: must accomplish
  const remainingSetups =
    dpr && dpr.setupsPlanned !== null && dpr.setupsCompleted !== null
      ? Math.max(0, dpr.setupsPlanned - dpr.setupsCompleted)
      : null;
  const mustAccomplishAnswer = dpr
    ? remainingSetups !== null
      ? `${remainingSetups} setup${remainingSetups === 1 ? "" : "s"} remaining`
      : "DPR in progress, setup plan not set"
    : "No DPR started yet for this project";

  // Answer 2: most likely to fail
  const failureSignals: string[] = [];
  const criticalIssues = openIssues.filter(
    (i) => i.severity === "safety_critical",
  );
  if (criticalIssues.length > 0) {
    failureSignals.push(
      `${criticalIssues.length} safety critical issue${criticalIssues.length === 1 ? "" : "s"}`,
    );
  }
  const warningIssues = openIssues.filter((i) => i.severity === "warning");
  if (warningIssues.length > 0) {
    failureSignals.push(
      `${warningIssues.length} open warning${warningIssues.length === 1 ? "" : "s"}`,
    );
  }
  const mostLikelyAnswer =
    failureSignals.length > 0
      ? failureSignals.join(", ")
      : "No material failure signals logged";

  // Answer 3: approved without proof
  const approvedWithoutProofAnswer =
    pendingApprovals > 0
      ? `${pendingApprovals} pending approval${pendingApprovals === 1 ? "" : "s"} still open`
      : "No pending approvals";

  // Answer 4: spend committed
  const spendAnswer = dpr
    ? todaysSpendCents > 0
      ? `$${(todaysSpendCents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} committed on shoot day`
      : "No new commitments today"
    : "No DPR to anchor spend window";

  // Answer 5: downstream consequence
  const downstreamParts: string[] = [];
  if (openOverages > 0) {
    downstreamParts.push(
      `${openOverages} open overage request${openOverages === 1 ? "" : "s"}`,
    );
  }
  if (efcVarianceCents > 1_000_000) {
    downstreamParts.push(
      `EFC variance $${(efcVarianceCents / 100).toLocaleString()} above internal budget`,
    );
  }
  const downstreamAnswer =
    downstreamParts.length > 0
      ? downstreamParts.join(", ")
      : "No material downstream consequence flagged";

  // Answer 6: decision to force before day end
  const decisionParts: string[] = [];
  if (dpr?.status === "in_progress") {
    const expectedWrapHours = 12;
    const startHours = dpr.startedAt
      ? (Date.now() - dpr.startedAt.getTime()) / (60 * 60 * 1000)
      : 0;
    if (startHours > expectedWrapHours) {
      decisionParts.push("DPR still in progress past expected wrap window");
    }
  }
  if (pendingApprovals > 0 && dpr?.status === "in_progress") {
    decisionParts.push(
      `Resolve ${pendingApprovals} pending approval${pendingApprovals === 1 ? "" : "s"} before wrap`,
    );
  }
  const decisionAnswer =
    decisionParts.length > 0
      ? decisionParts.join(", ")
      : "No forced decision required";

  const answers: CommandCardAnswer[] = [
    {
      key: "must_accomplish",
      question: COMMAND_QUESTIONS[0].question,
      answer: mustAccomplishAnswer,
      details: {
        dprStatus: dpr?.status ?? null,
        setupsPlanned: dpr?.setupsPlanned ?? null,
        setupsCompleted: dpr?.setupsCompleted ?? null,
        remainingSetups,
      },
    },
    {
      key: "most_likely_to_fail",
      question: COMMAND_QUESTIONS[1].question,
      answer: mostLikelyAnswer,
      details: {
        openIssues: openIssues.map((i) => ({
          id: i.id,
          title: i.title,
          severity: i.severity,
        })),
      },
    },
    {
      key: "approved_without_proof",
      question: COMMAND_QUESTIONS[2].question,
      answer: approvedWithoutProofAnswer,
      details: { pendingApprovals },
    },
    {
      key: "spend_committed",
      question: COMMAND_QUESTIONS[3].question,
      answer: spendAnswer,
      details: { todaysSpendCents, hasDPR: dpr !== null },
    },
    {
      key: "downstream_consequence",
      question: COMMAND_QUESTIONS[4].question,
      answer: downstreamAnswer,
      details: { openOverages, efcVarianceCents, forecastCents },
    },
    {
      key: "decision_to_force",
      question: COMMAND_QUESTIONS[5].question,
      answer: decisionAnswer,
      details: {
        dprStatus: dpr?.status ?? null,
        dprStartedAt: dpr?.startedAt ? dpr.startedAt.toISOString() : null,
      },
    },
  ];

  return {
    projectId,
    dprId: dpr?.id ?? null,
    compiledAt: new Date().toISOString(),
    answers,
  };
}
