import { computeBacklogAndAR } from "@/lib/backlog-ar";
import { computePipelineForecast, STAGE_LABELS } from "@/lib/pipeline-forecast";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import {
  AttentionQueue,
  FinanceOSPage,
  OperatingRows,
  TimelineStream,
  formatCents,
  type AttentionItem,
  type OperatingRow,
  type TimelineGroup,
} from "@/components/admin/finance/FinancialOS";

export const metadata = { title: "Revenue · Production Engine" };

/**
 * Display the REAL, user-entered deal value (estimated low/high range or its
 * midpoint), not the stage-probability-weighted figure. The stage weights are
 * hardcoded default odds, not GLM-configured, so a weighted dollar amount is a
 * fabricated forecast. Ordering by the weighted value is fine; presenting it as
 * a deal's value is not.
 */
function dealValueLabel(row: {
  estimatedValueLow: number | null;
  estimatedValueHigh: number | null;
  estimatedMidpoint: number;
}): string {
  const { estimatedValueLow: lo, estimatedValueHigh: hi } = row;
  if (lo == null && hi == null) return "Not estimated";
  if (lo != null && hi != null && hi !== lo) {
    return `${formatCents(lo)} to ${formatCents(hi)}`;
  }
  return formatCents(row.estimatedMidpoint);
}

/** How many rows each preview group shows before it says it is truncating. */
const PREVIEW_LIMIT = 5;

async function RevenuePage() {
  const [pipeline, backlog] = await Promise.all([
    computePipelineForecast(),
    computeBacklogAndAR(),
  ]);

  const ar61PlusCount = backlog.buckets[2].count + backlog.buckets[3].count;
  const attention: AttentionItem[] = [];

  if (backlog.buckets[3].count > 0) {
    attention.push({
      title: `${backlog.buckets[3].count} invoice${backlog.buckets[3].count === 1 ? "" : "s"} over 90 days`,
      detail: `${formatCents(backlog.buckets[3].totalCents)} is overdue and needs a follow-up call.`,
      tone: "danger",
      meta: "Collections",
    });
  }

  if (backlog.buckets[2].count > 0) {
    attention.push({
      title: `${backlog.buckets[2].count} invoice${backlog.buckets[2].count === 1 ? "" : "s"} entering late-stage collections`,
      detail: `${formatCents(backlog.buckets[2].totalCents)} is 61-90 days past due.`,
      tone: "watch",
      meta: "AR",
    });
  }

  if (backlog.backlogRows.length > 0) {
    attention.push({
      title: `${formatCents(backlog.totalBacklogCents)} sold but not invoiced across ${backlog.backlogRows.length} ${backlog.backlogRows.length === 1 ? "job" : "jobs"}`,
      detail: "Bill these jobs before costs pile up.",
      tone: "watch",
      meta: "Billing",
    });
  }

  if (pipeline.staleOpps.length > 0) {
    attention.push({
      title: `${pipeline.staleOpps.length} lead${pipeline.staleOpps.length === 1 ? "" : "s"} to follow up on`,
      detail: "Leads worth real money go cold after sitting 30 days untouched.",
      tone: "watch",
      meta: "Pipeline",
    });
  }

  // A preview group's label states how many of the total rows it is showing,
  // so a headline figure is never quoted against a silently truncated list.
  function previewLabel(base: string, shown: number, total: number): string {
    return total > shown ? `${base} (${shown} of ${total})` : base;
  }

  const realizationTimeline: TimelineGroup[] = [
    {
      label: previewLabel(
        "Ready to invoice",
        Math.min(PREVIEW_LIMIT, backlog.backlogRows.length),
        backlog.backlogRows.length,
      ),
      items: backlog.backlogRows.slice(0, PREVIEW_LIMIT).map((row) => ({
        label: "Ready",
        title: row.title,
        detail: `${row.clientName ?? "Client not set"} / ${
          row.invoicedCents > 0
            ? `${formatCents(row.invoicedCents)} invoiced`
            : "No invoice sent"
        }`,
        amount: formatCents(row.remainingCents),
        tone: "watch",
        href: `/app/production/projects/${row.projectId}?tab=budget&panel=deliver`,
      })),
    },
    {
      label: previewLabel(
        "Chasing payment",
        Math.min(PREVIEW_LIMIT, backlog.arRows.length),
        backlog.arRows.length,
      ),
      items: backlog.arRows.slice(0, PREVIEW_LIMIT).map((row) => ({
        label: row.daysPastDue > 0 ? `+${row.daysPastDue}d` : "Current",
        title: row.number,
        detail: `${row.contactName ?? "Client"} / ${row.projectTitle ?? "Project not linked"} / due ${row.dueAt ?? "not set"}`,
        amount: formatCents(row.totalCents),
        tone:
          row.daysPastDue > 90
            ? "danger"
            : row.daysPastDue > 60
              ? "watch"
              : "neutral",
        href: `/app/documents/${row.invoiceId}`,
      })),
    },
  ];

  const pipelineRows: OperatingRow[] = pipeline.rows.slice(0, 8).map((row) => ({
    title: row.title,
    detail: `${row.company ?? "No company"} / ${STAGE_LABELS[row.stage]} / ${row.lastTouch ? `last touch ${row.lastTouch}` : "no last touch"}`,
    state:
      row.daysSinceTouch != null && row.daysSinceTouch > 30
        ? "Follow-up needed"
        : row.stage === "WAITING_CLIENT_FEEDBACK"
          ? "Awaiting client"
          : "Revenue active",
    value: dealValueLabel(row),
    tone:
      row.daysSinceTouch != null && row.daysSinceTouch > 30 ? "watch" : "good",
    meta: row.daysSinceTouch != null ? `${row.daysSinceTouch}d` : undefined,
  }));

  const billingRows: OperatingRow[] = [
    ...backlog.backlogRows.map((row) => ({
      title: row.title,
      detail: `${row.clientName ?? "Client not set"} / contracted ${formatCents(row.contractedBaseCents)} / invoiced ${formatCents(row.invoicedCents)} / paid ${formatCents(row.paidCents)}`,
      state: "Ready to invoice",
      value: formatCents(row.remainingCents),
      tone: "watch" as const,
      href: `/app/production/projects/${row.projectId}?tab=budget&panel=deliver`,
    })),
    ...backlog.arRows.map((row) => ({
      title: row.number,
      detail: `${row.contactName ?? "Client"} / ${row.projectTitle ?? "Project not linked"} / due ${row.dueAt ?? "not set"}`,
      state: row.daysPastDue > 0 ? "Collections follow-up" : "Awaiting payment",
      value: formatCents(row.totalCents),
      tone:
        row.daysPastDue > 90
          ? ("danger" as const)
          : row.daysPastDue > 60
            ? ("watch" as const)
            : ("neutral" as const),
      href: `/app/documents/${row.invoiceId}`,
      meta: row.daysPastDue > 0 ? `+${row.daysPastDue}d` : undefined,
    })),
  ];

  const pressureTitle =
    ar61PlusCount > 0
      ? "Overdue invoices to chase"
      : backlog.totalBacklogCents > 0 || pipeline.staleOpps.length > 0
        ? "Some invoices need attention"
        : "Getting paid is on track";

  // Same split the other money pages make: no lead, no sold work and no invoice
  // means this workspace has not started selling, which is not the same claim
  // as "you are fully billed and fully paid".
  const noRevenueHistory =
    pipeline.rows.length === 0 &&
    backlog.backlogRows.length === 0 &&
    backlog.arRows.length === 0;

  return (
    <FinanceOSPage active="revenue" title={pressureTitle}>
      <AttentionQueue
        title="Needs attention"
        items={attention}
        emptyTitle={
          noRevenueHistory
            ? "No leads or invoices yet."
            : "Nothing to chase right now."
        }
        emptyDetail={
          noRevenueHistory
            ? "Add a lead in Bids. This page then tracks it through to sold work, an invoice, and payment, and tells you when one of those stalls."
            : "No lead has sat untouched for 30 days, no sold work is unbilled, and no invoice is past due."
        }
      />

      <TimelineStream
        title="Turning work into cash"
        groups={realizationTimeline}
        emptyTitle={
          noRevenueHistory
            ? "No sold work yet."
            : "Nothing waiting to bill or collect."
        }
        emptyDetail={
          noRevenueHistory
            ? "Work you have won appears here first as ready to invoice, then as an invoice waiting on payment, so you can see where the money is stuck."
            : "Every sold project is invoiced and every invoice you have sent has been paid."
        }
      />

      <OperatingRows
        title="Open leads"
        rows={pipelineRows}
        emptyTitle={noRevenueHistory ? "No leads yet." : "No open leads."}
        emptyDetail={
          noRevenueHistory
            ? "Add a lead in Bids and it appears here with the value you estimated, plus how long since anyone touched it."
            : "Every lead has been won, lost, or closed out."
        }
      />

      <OperatingRows
        title="Invoices to send and chase"
        rows={billingRows}
        emptyTitle={
          noRevenueHistory
            ? "No invoices yet."
            : "No invoices to send or chase."
        }
        emptyDetail={
          noRevenueHistory
            ? "Two things collect here: work you have sold but not yet billed, and invoices you have sent that are still unpaid."
            : "Everything you have sold is billed, and everything billed is paid."
        }
      />
    </FinanceOSPage>
  );
}

export default async function RevenuePageScoped() {
  const rendered = await runPageInTenantScope(RevenuePage);
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
