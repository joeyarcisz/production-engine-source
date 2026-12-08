import {
  getProjectFinancials,
  formatCents,
} from "@/lib/project-financials";
import { canComputeMargin } from "@/lib/finance-trust";

interface Props {
  projectId: string;
}

interface RowProps {
  label: string;
  value: string;
  meaning: string;
  tone?: "default" | "urgent" | "positive" | "warning";
}

function Row({ label, value, meaning, tone = "default" }: RowProps) {
  const valueColor =
    tone === "urgent"
      ? "text-red-300"
      : tone === "positive"
        ? "text-[#3b654d]"
        : tone === "warning"
          ? "text-amber-300"
          : "text-steel";
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-card-border/60 py-3 last:border-b-0">
      <div className="flex-1 min-w-0">
        <h4 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
          {label}
        </h4>
        <p className="text-xs text-muted mt-0.5">{meaning}</p>
      </div>
      <p
        className={`font-[family-name:var(--font-heading)] text-2xl whitespace-nowrap ${valueColor}`}
      >
        {value}
      </p>
    </div>
  );
}

/**
 * Project Money, the default summary every finance surface reads from.
 * Renders the 7-row "Project Money" view from the financial architecture:
 *   Project Value, Paid So Far, Still Needs Billing, Waiting on Payment,
 *   Costs So Far, Current Margin, Cash Floated.
 *
 * Reads getProjectFinancials() directly (server component). Drop in anywhere
 * a project page wants a single canonical money summary; do not invent a
 * second calc.
 */
async function ProjectMoneyCardBody({ projectId }: Props) {
  const f = await getProjectFinancials(projectId);

  // Costs So Far is computed in getProjectFinancials, not here. It read
  // max(invoiced, committed) at this line and claimed in a comment to include
  // paid rows, which it did not: paid is its own stage sum, and every path
  // that records money leaving reconciles to it and voids the invoiced row it
  // replaces. So marking a vendor invoice paid dropped its cost out of this
  // number, and a paid crew invoice never entered it.
  const costsSoFarCents = f.costsSoFarCents;

  // Data-trust gate (lib/finance-trust, Rule 1: no margin without real revenue
  // AND real recorded cost). With the cost ledger empty (committed and invoiced
  // both $0), currentMargin equals approved revenue minus 0, so "Current Margin"
  // would read the entire contract as profit. Hide the margin and the cash-float
  // exposure until there is real recorded cost, rather than show a fabricated
  // number. Costs So Far ($0 when nothing is booked) stays: zero recorded cost
  // is a real, truthful value, not an invented one.
  const hasRealRevenue = f.approvedRevenueCents > 0;
  const hasRealExpenses = costsSoFarCents > 0;
  const showMargin = canComputeMargin({ hasRealRevenue, hasRealExpenses });

  const marginTone =
    f.currentMarginCents < 0
      ? "urgent"
      : f.currentMarginCents === 0
        ? "default"
        : "positive";

  const exposureTone =
    f.floatedExposureCents > 0
      ? "warning"
      : f.floatedExposureCents < 0
        ? "default"
        : "default";

  return (
    <div className="border border-card-border rounded-md bg-card p-5">
      <header className="mb-3 flex items-baseline justify-between">
        <h3 className="font-[family-name:var(--font-heading)] text-base uppercase tracking-widest text-steel">
          Project Money
        </h3>
        {f.overdueInvoiceCount > 0 ? (
          <span className="text-xs text-red-300">
            {f.overdueInvoiceCount} overdue invoice
            {f.overdueInvoiceCount === 1 ? "" : "s"}
          </span>
        ) : f.openInvoiceCount > 0 ? (
          <span className="text-xs text-muted">
            {f.openInvoiceCount} open invoice
            {f.openInvoiceCount === 1 ? "" : "s"}
          </span>
        ) : null}
      </header>

      <Row
        label="Project Value"
        meaning="Approved contract amount"
        value={formatCents(f.approvedRevenueCents)}
      />
      <Row
        label="Paid So Far"
        meaning="Cash received"
        value={formatCents(f.receivedRevenueCents)}
        tone={f.receivedRevenueCents > 0 ? "positive" : "default"}
      />
      <Row
        label="Still Needs Billing"
        meaning="Approved value not yet invoiced"
        value={formatCents(f.remainingToBillCents)}
        tone={f.remainingToBillCents > 0 ? "warning" : "default"}
      />
      <Row
        label="Waiting on Payment"
        meaning="Invoiced but unpaid"
        value={formatCents(f.remainingToCollectCents)}
        tone={
          f.overdueInvoiceCount > 0
            ? "urgent"
            : f.remainingToCollectCents > 0
              ? "warning"
              : "default"
        }
      />
      <Row
        label="Costs So Far"
        meaning="Actual + committed spend"
        value={formatCents(costsSoFarCents)}
      />
      {showMargin ? (
        <Row
          label="Current Margin"
          meaning="Project value minus costs so far"
          value={formatCents(f.currentMarginCents)}
          tone={marginTone}
        />
      ) : null}
      {hasRealExpenses ? (
        <Row
          label="Cash Floated"
          meaning="Cash floated before being paid back"
          value={formatCents(f.floatedExposureCents)}
          tone={exposureTone}
        />
      ) : null}

      {f.pendingRevenueCents !== 0 ? (
        <p className="mt-3 text-xs text-muted">
          {formatCents(f.pendingRevenueCents)} in pending change orders not
          included in Project Value.
        </p>
      ) : null}
    </div>
  );
}

export default async function ProjectMoneyCard(props: Props) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => ProjectMoneyCardBody(props));
}
