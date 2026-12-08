/**
 * Read-only MCP tools that answer the questions a producer asks about the
 * business, not one record at a time: are we over budget, what is late, who
 * owes whom, what is coming in. Each wraps the helper the app's own page uses,
 * so the assistant and the screen cannot disagree.
 *
 * Same rules as lib/mcp/tools.ts: the route runs every call inside the
 * token's tenant scope, so the scoped `prisma` client adds the tenant filter,
 * and money leaves as { amount, currency, display } with integer cents.
 */

import { prisma } from "@/lib/prisma";
import type { ApiTokenPrincipal } from "@/lib/api-tokens";
import { McpParamsError, McpToolError, type McpToolDefinition } from "@/lib/mcp/protocol";
import { money } from "@/lib/mcp/tools";
import { lineGrandTotalCents } from "@/lib/budget-utils";
import { AICP_CATEGORIES } from "@/lib/production-types";
import {
  buildBudgetRisks,
  computeBudgetConfidence,
  computeBudgetFinanceMetrics,
  type BudgetRiskInput,
} from "@/lib/budget-command-center";
import { computeBurnReport } from "@/lib/burn-rate";
import { deriveDeliverableAttention, summarizeDeliverables } from "@/lib/deliverable-attention";
import { reviewLinkState } from "@/lib/review-space";
import { computeBacklogAndAR } from "@/lib/backlog-ar";
import { computeAP } from "@/lib/ap-aging";
import { computePipelineForecast, STAGE_LABELS } from "@/lib/pipeline-forecast";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { isoDayInZone } from "@/lib/dates";

const AICP_NAMES = new Map<string, string>(AICP_CATEGORIES.map((category) => [category.code, category.name]));
const ROW_CAP = 10;
const DELIVERABLE_CAP = 50;
const DUE_SOON_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const DELIVERABLE_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: "Not started",
  IN_PRODUCTION: "In production",
  IN_EDIT: "In edit",
  IN_REVIEW: "In review",
  REVISION: "Revisions requested",
  APPROVED: "Approved",
  DELIVERED: "Delivered",
};

const dollarsToCents = (dollars: number) => Math.round(dollars * 100);

function projectIdOf(args: Record<string, unknown>, required: boolean) {
  const value = args.projectId;
  if (value == null || value === "") {
    if (required) throw new McpParamsError("projectId is required.");
    return undefined;
  }
  if (typeof value !== "string") throw new McpParamsError("projectId must be a string.");
  const trimmed = value.trim();
  if (!trimmed && required) throw new McpParamsError("projectId is required.");
  if (trimmed.length > 200) throw new McpParamsError("projectId is too long.");
  return trimmed || undefined;
}

export function buildBusinessTools(principal: ApiTokenPrincipal): McpToolDefinition[] {
  void principal;
  return [
    {
      name: "budget_status",
      title: "Are we over budget",
      description:
        "One project's budget health: estimated vs committed vs actual cost, variance, the burn pace, a confidence score with what is weak, the risks flagged, and the budget lines most over their estimate.",
      inputSchema: {
        type: "object",
        properties: { projectId: { type: "string", description: "A Production Engine project id." } },
        required: ["projectId"],
        additionalProperties: false,
      },
      run: async (args) => {
        const projectId = projectIdOf(args, true)!;
        const project = await prisma.project.findFirst({
          where: { id: projectId, deletedAt: null },
          select: { id: true, name: true, endDate: true },
        });
        if (!project) throw new McpToolError(`No project with id ${projectId} in this workspace.`);
        const budget = await prisma.projectBudget.findFirst({ where: { projectId }, include: { lineItems: true } });
        if (!budget) {
          return { project: { id: project.id, name: project.name }, budget: null, message: "This project has no production budget yet." };
        }
        const [changeOrders, commitmentTotals, revenueTotals, deliverables] = await Promise.all([
          prisma.changeOrder.findMany({ where: { projectId }, select: { status: true, clientPriceDeltaCents: true } }),
          prisma.commitmentLedgerEntry.groupBy({
            by: ["lifecycleStage"],
            where: { projectId, voidedAt: null },
            _sum: { amountCents: true },
          }),
          prisma.revenueLedgerEntry.groupBy({
            by: ["lifecycleStage"],
            where: { projectId, voidedAt: null },
            _sum: { amountCents: true },
          }),
          prisma.deliverable.findMany({
            where: { projectId },
            select: { id: true, title: true, platform: true, status: true, dueDate: true },
          }),
        ]);

        // The same cost stack as get_budget: AICP lines, then the percent add-ons.
        const aicp = budget.lineItems.filter((line) => AICP_NAMES.has(line.category));
        const subtotal = aicp.reduce((sum, line) => sum + lineGrandTotalCents(line), 0);
        const estimatedCents =
          subtotal +
          Math.round((subtotal * budget.insuranceBps) / 10_000) +
          Math.round((subtotal * budget.contingencyBps) / 10_000) +
          Math.round((subtotal * budget.productionFeeBps) / 10_000);
        const stageCents = (stages: string[]) =>
          commitmentTotals
            .filter((row) => stages.includes(row.lifecycleStage))
            .reduce((sum, row) => sum + (row._sum.amountCents ?? 0), 0);
        const committedCents = stageCents(["committed", "invoiced"]);
        const lineActualCents = aicp.reduce((sum, line) => sum + (line.actualCents ?? 0), 0);
        const actualCents = Math.max(stageCents(["paid"]), lineActualCents);
        const receivedCents = revenueTotals
          .filter((row) => row.lifecycleStage === "paid")
          .reduce((sum, row) => sum + (row._sum.amountCents ?? 0), 0);
        const approvedChangesCents = changeOrders
          .filter((order) => order.status === "approved")
          .reduce((sum, order) => sum + (order.clientPriceDeltaCents ?? 0), 0);
        const hasClientPrice = budget.contractedBaseCents != null && budget.contractedBaseCents > 0;
        const clientPriceCents = hasClientPrice ? (budget.contractedBaseCents ?? 0) + approvedChangesCents : null;

        // The command-center helpers work in dollars, as the Budget tab feeds them.
        const metrics = computeBudgetFinanceMetrics({
          clientPrice: clientPriceCents == null ? null : clientPriceCents / 100,
          forecastCost: estimatedCents > 0 ? estimatedCents / 100 : null,
          committedTotal: committedCents / 100,
          actualTotal: actualCents / 100,
          receivedTotal: receivedCents / 100,
          targetMarginPercent: budget.marginTargetBps == null ? null : budget.marginTargetBps / 100,
        });
        const riskInput: BudgetRiskInput = {
          metrics,
          campaignEndDate: project.endDate,
          deliverables: deliverables.map((row) => ({
            id: row.id,
            name: row.title,
            platform: row.platform,
            dueDate: row.dueDate,
            status: row.status,
          })),
        };
        const risks = buildBudgetRisks(riskInput);
        const confidence = computeBudgetConfidence(riskInput);

        let burn: Awaited<ReturnType<typeof computeBurnReport>> | null = null;
        try {
          burn = await computeBurnReport(projectId);
        } catch {
          burn = null;
        }

        const overLines = aicp
          .map((line) => {
            const estimate = lineGrandTotalCents(line);
            return { line, estimate, over: (line.actualCents ?? 0) - estimate };
          })
          .filter((row) => row.line.actualCents != null && row.over > 0)
          .sort((a, b) => b.over - a.over)
          .slice(0, 5);

        return {
          project: { id: project.id, name: project.name },
          estimated: money(estimatedCents),
          committed: money(committedCents),
          actual: money(actualCents),
          clientPrice: money(clientPriceCents),
          received: money(receivedCents),
          // Forecast cost minus the larger of committed and actual; negative is over.
          variance: metrics.variance == null ? null : money(dollarsToCents(metrics.variance)),
          isOverBudget: metrics.variance != null && metrics.variance < 0,
          projectedMargin: metrics.projectedMargin == null ? null : money(dollarsToCents(metrics.projectedMargin)),
          marginPercent: metrics.marginPercent == null ? null : Math.round(metrics.marginPercent * 10) / 10,
          burn: burn
            ? {
                pace: burn.pace === "over" ? "Over pace" : burn.pace === "under" ? "Under pace" : "On pace",
                enoughDataToProject: !burn.insufficientData,
                shootDaysTotal: burn.daysTotal,
                shootDaysCompleted: burn.daysCompleted,
                shootDaysRemaining: burn.daysRemaining,
                spentToDate: money(dollarsToCents(burn.spendToDate)),
                committedToDate: money(dollarsToCents(burn.committedToDate)),
                averageDailyBurn: money(dollarsToCents(burn.avgDailyBurn)),
                projectedAtWrap: money(dollarsToCents(burn.projectedEndOfShoot)),
                // burn.variance is projected end of shoot minus the budget: negative means under budget.
                ...(burn.variance <= 0
                  ? { projectedUnderBudgetBy: money(dollarsToCents(-burn.variance)) }
                  : { projectedOverBudgetBy: money(dollarsToCents(burn.variance)) }),
              }
            : null,
          confidence: {
            scoreOutOf100: confidence.score,
            howScored:
              "Starts at 100 and loses points for each weak item and each flagged risk. Strong items are checks that passed; they do not add points, so a low score can sit beside strong items when risks are flagged.",
            strong: confidence.strong,
            weak: confidence.weak,
          },
          risks: risks.slice(0, 5).map((risk) => ({
            severity: risk.severity,
            title: risk.title,
            explanation: risk.explanation,
            suggestedAction: risk.suggestedAction,
          })),
          linesMostOverBudget: overLines.map(({ line, estimate, over }) => ({
            category: AICP_NAMES.get(line.category) ?? line.category,
            description: line.description,
            estimate: money(estimate),
            actual: money(line.actualCents),
            over: money(over),
          })),
        };
      },
    },
    {
      name: "deliverables_status",
      title: "Deliverables status",
      description:
        "What is late, due in the next 7 days, and waiting on client review, for one project or every active project. Dates are days in the workspace time zone.",
      inputSchema: {
        type: "object",
        properties: { projectId: { type: "string", description: "Only this project. Omit for all active projects." } },
        additionalProperties: false,
      },
      run: async (args) => {
        const projectId = projectIdOf(args, false);
        const timeZone = await getTenantTimeZone();
        const now = new Date();
        if (projectId) {
          const exists = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
          if (!exists) throw new McpToolError(`No project with id ${projectId} in this workspace.`);
        }
        const rows = await prisma.deliverable.findMany({
          where: {
            project: {
              deletedAt: null,
              ...(projectId ? { id: projectId } : { OR: [{ phase: null }, { phase: { not: "closed" } }] }),
            },
          },
          include: {
            project: { select: { id: true, name: true } },
            versions: {
              orderBy: { versionNumber: "desc" },
              take: 1,
              select: {
                versionNumber: true,
                decision: true,
                createdAt: true,
                _count: { select: { notes: { where: { parentId: null, resolvedAt: null } } } },
              },
            },
            reviewLinks: { select: { publishedAt: true, expiresAt: true, revokedAt: true } },
          },
          orderBy: [{ dueDate: "asc" }, { sortOrder: "asc" }],
        });
        const items = rows.map((row) => {
          const version = row.versions[0];
          const input = {
            status: row.status,
            dueDate: row.dueDate ? row.dueDate.toISOString() : null,
            review: {
              latestVersion: version?.versionNumber ?? null,
              latestDecision: version?.decision ?? null,
              latestUploadedAt: version ? version.createdAt.toISOString() : null,
              openNotes: version?._count.notes ?? 0,
              hasLiveLink: row.reviewLinks.some((link) => reviewLinkState(link, now) === "live"),
              inPortal: row.clientVisible,
            },
          };
          return { row, input, attention: deriveDeliverableAttention(input, now) };
        });
        const summary = summarizeDeliverables(items.map((item) => item.input), now);
        const soonEnd = now.getTime() + DUE_SOON_DAYS * MS_PER_DAY;
        const shape = (item: (typeof items)[number]) => ({
          id: item.row.id,
          title: item.row.title,
          project: item.row.project,
          status: DELIVERABLE_STATUS_LABELS[item.row.status] ?? item.row.status,
          due: item.row.dueDate ? isoDayInZone(item.row.dueDate, timeZone) : null,
          note: item.attention.headline,
        });
        const overdue = items.filter((item) => item.attention.kind === "overdue");
        const dueSoon = items.filter(
          (item) =>
            item.attention.underlying !== "done" &&
            item.row.dueDate &&
            item.row.dueDate.getTime() >= now.getTime() &&
            item.row.dueDate.getTime() <= soonEnd,
        );
        const waitingOnClient = items.filter((item) => item.attention.underlying === "client");
        const cap = <T>(list: T[]) => list.slice(0, DELIVERABLE_CAP);
        return {
          timeZone,
          today: isoDayInZone(now, timeZone),
          counts: {
            total: items.length,
            late: summary.overdue,
            dueWithin7Days: dueSoon.length,
            waitingOnClient: summary.client,
            waitingOnUs: summary.ours,
          },
          nextDue: summary.nextDue ? isoDayInZone(summary.nextDue, timeZone) : null,
          late: cap(overdue).map(shape),
          dueSoon: cap(dueSoon).map(shape),
          waitingOnClient: cap(waitingOnClient).map(shape),
          truncated:
            overdue.length > DELIVERABLE_CAP || dueSoon.length > DELIVERABLE_CAP || waitingOnClient.length > DELIVERABLE_CAP,
        };
      },
    },
    {
      name: "money_snapshot",
      title: "Who owes whom",
      description:
        "Workspace-wide: what clients owe us (open invoices, aged by days past due), what we owe vendors and crew (aged), and backlog still to bill on open jobs.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const [ar, ap] = await Promise.all([computeBacklogAndAR(), computeAP()]);
        const arRows = [...ar.arRows].sort((a, b) => b.balanceCents - a.balanceCents);
        const apRows = [...ap.rows].sort((a, b) => b.amountCents - a.amountCents);
        const backlogRows = [...ar.backlogRows].sort((a, b) => b.remainingCents - a.remainingCents);
        return {
          owedToUs: {
            total: money(ar.totalARCents),
            aging: ar.buckets.map((bucket) => ({ label: bucket.label, count: bucket.count, total: money(bucket.totalCents) })),
            invoices: arRows.slice(0, ROW_CAP).map((row) => ({
              number: row.number,
              project: row.projectTitle,
              billTo: row.contactName,
              balance: money(row.balanceCents),
              dueAt: row.dueAt,
              daysPastDue: row.daysPastDue,
            })),
            truncated: arRows.length > ROW_CAP,
          },
          weOwe: {
            total: money(ap.totalCents),
            vendors: money(ap.totalUnpaidVendor),
            crew: money(ap.totalUnpaidCrew),
            aging: ap.buckets.map((bucket) => ({ label: bucket.label, count: bucket.count, total: money(bucket.totalCents) })),
            bills: apRows.slice(0, ROW_CAP).map((row) => ({
              kind: row.kind === "crew" ? "Crew bill" : "Vendor bill",
              number: row.number,
              payee: row.vendorOrCrewName,
              project: row.projectTitle,
              amount: money(row.amountCents),
              dueDate: row.dueDate,
              daysPastDue: row.daysPastDue,
            })),
            unreadableAmounts: ap.unreadableAmountCount,
            truncated: apRows.length > ROW_CAP,
          },
          backlog: {
            total: money(ar.totalBacklogCents),
            projects: backlogRows.slice(0, ROW_CAP).map((row) => ({
              projectId: row.projectId,
              name: row.title,
              client: row.clientName,
              contracted: money(row.contractedBaseCents),
              invoiced: money(row.invoicedCents),
              paid: money(row.paidCents),
              remainingToBill: money(row.remainingCents),
            })),
            truncated: backlogRows.length > ROW_CAP,
          },
        };
      },
    },
    {
      name: "pipeline",
      title: "Bids and pipeline",
      description:
        "Open bids and opportunities with the forecast: estimated value, stage-weighted value, counts by stage, and deals not touched in over 30 days. Won, lost and on-hold deals are excluded.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      run: async () => {
        const report = await computePipelineForecast();
        const shape = (row: (typeof report.rows)[number]) => ({
          id: row.id,
          title: row.title,
          company: row.company,
          stage: STAGE_LABELS[row.stage] ?? row.stage,
          estimatedLow: money(row.estimatedValueLow),
          estimatedHigh: money(row.estimatedValueHigh),
          weighted: money(row.weightedValue),
          lastTouch: row.lastTouch,
          daysSinceTouch: row.daysSinceTouch,
        });
        return {
          openCount: report.totalOpenCount,
          totalEstimated: money(report.totalEstimatedValue),
          totalWeighted: money(report.totalWeightedValue),
          byStage: report.byStage.map((bucket) => ({
            stage: STAGE_LABELS[bucket.stage] ?? bucket.stage,
            count: bucket.count,
            estimated: money(bucket.totalEstimated),
            weighted: money(bucket.weightedValue),
          })),
          opportunities: report.rows.slice(0, 25).map(shape),
          notTouchedInOver30Days: report.staleOpps.slice(0, ROW_CAP).map(shape),
          truncated: report.rows.length > 25 || report.staleOpps.length > ROW_CAP,
        };
      },
    },
  ];
}
