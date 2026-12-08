"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  groupBillableLines,
  presetSelection,
  presetIsEmpty,
  reconcileSelection,
  selectionTotalCents,
  selectionToInvoiceLineItems,
  MAX_INVOICE_LINE_ITEMS,
  type BillableBudgetLine,
  type BillableGroup,
  type BillingPreset,
} from "@/lib/budget-billing";
import { displayErrorMessage, readApiError, ApiMessageError } from "@/lib/safe-error";

/**
 * Invoice a selection of the budget instead of a percentage of the contract.
 *
 * The one-click actions next to this bill the whole job: half now, the rest at
 * the end. A client whose AP department codes labor and equipment to separate
 * accounts needs two invoices split along the budget's own lines, which no
 * percentage can express.
 *
 * Collapsed until asked for, and the budget is not fetched until it opens, so
 * the card's first paint is unchanged. Renders nothing but a short line when
 * the budget has no priced lines.
 *
 * An inline section, not a modal. On submit it hands off to the `manual`
 * billing action and the existing invoice editor, so nothing about numbering,
 * tax, the revenue ledger, or sending changes here.
 */

/** Client-safe cents formatter. Mirrors the one in BillingActionsCard, which
 *  documents why lib/project-financials cannot be imported from a client. */
function formatDollars(cents: number): string {
  const dollars = cents / 100;
  const sign = dollars < 0 ? "-" : "";
  return `${sign}$${Math.abs(dollars).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const BUTTON =
  "text-[10px] uppercase tracking-widest px-3 py-2 rounded transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50 disabled:cursor-not-allowed";
const OUTLINE = `${BUTTON} border border-steel/60 text-white hover:border-steel hover:bg-white/5`;
const SOLID = `${BUTTON} bg-steel text-black hover:bg-white`;
const CHIP =
  "text-[10px] uppercase tracking-widest px-2 py-1 rounded border border-card-border text-muted hover:text-white hover:border-steel transition-colors font-[family-name:var(--font-heading)]";

type LoadState = "idle" | "loading" | "ready" | "error";

export default function BudgetSplitInvoice({
  projectId,
  approvedRevenueCents,
  invoicedRevenueCents,
}: {
  projectId: string;
  approvedRevenueCents: number;
  invoicedRevenueCents: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<LoadState>("idle");
  const [groups, setGroups] = useState<BillableGroup[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [summarize, setSummarize] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchBudget = useCallback(async () => {
    setLoad("loading");
    try {
      const res = await fetch(`/api/production/projects/${projectId}/budget`, {
        cache: "no-store",
        credentials: "include",
      });
      if (!res.ok) {
        setLoad("error");
        return;
      }
      // The budget route wires its cents columns out as dollars (`rate`,
      // `otRate`, `markupPercent`), which is exactly what lineGrandTotal reads.
      // groupBillableLines converts back to cents once, at that boundary.
      const data = (await res.json()) as { lineItems?: BillableBudgetLine[] };
      setGroups(groupBillableLines(data.lineItems ?? []));
      setLoad("ready");
    } catch {
      setLoad("error");
    }
  }, [projectId]);

  /** Opening is what needs the budget, so the fetch hangs off the click and
   *  not an effect. Re-opening reuses what was already loaded. */
  function openPanel() {
    setOpen(true);
    if (load === "idle") void fetchBudget();
  }

  const totalCents = useMemo(
    () => selectionTotalCents(groups, selected),
    [groups, selected],
  );

  const reconciliation = useMemo(
    () =>
      reconcileSelection({
        selectedCents: totalCents,
        approvedRevenueCents,
        invoicedRevenueCents,
      }),
    [totalCents, approvedRevenueCents, invoicedRevenueCents],
  );

  const lineItems = useMemo(
    () => selectionToInvoiceLineItems(groups, selected, { summarize }),
    [groups, selected, summarize],
  );

  const overLineCap = lineItems.length > MAX_INVOICE_LINE_ITEMS;

  function toggleLine(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleGroup(group: BillableGroup) {
    const groupIds = group.lines.map((l) => l.id);
    const allOn = groupIds.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of groupIds) {
        if (allOn) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  function applyPreset(preset: BillingPreset) {
    setSelected(new Set(presetSelection(groups, preset)));
  }

  async function createInvoice() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/invoices/from-action`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ action: "manual", lineItems }),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not create the invoice."),
        );
      }
      const data = (await res.json()) as { id?: string };
      if (!data.id) {
        setError("The invoice was not created. Try again.");
        setSubmitting(false);
        return;
      }
      router.push(
        `/app/production/projects/${projectId}/invoicing/${data.id}`,
      );
      return;
    } catch (e) {
      setError(displayErrorMessage(e, "Could not create the invoice."));
    }
    setSubmitting(false);
  }

  if (!open) {
    return (
      <button type="button" onClick={openPanel} className={OUTLINE}>
        Invoice part of the budget
      </button>
    );
  }

  if (load === "loading" || load === "idle") {
    return (
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        Loading budget...
      </p>
    );
  }

  if (load === "error") {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Could not load the budget.
        </span>
        <button type="button" onClick={fetchBudget} className={CHIP}>
          Retry
        </button>
      </div>
    );
  }

  // A budget with no priced lines has nothing to split. Say so rather than
  // rendering an empty selector with a dead Create button.
  if (groups.length === 0) {
    return (
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        No priced budget lines to invoice yet.
      </p>
    );
  }

  return (
    <section className="border border-card-border rounded p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mr-1">
          Select lines
        </span>
        {!presetIsEmpty(groups, "labor") && (
          <button
            type="button"
            onClick={() => applyPreset("labor")}
            className={CHIP}
          >
            Labor
          </button>
        )}
        {!presetIsEmpty(groups, "gear") && (
          <button
            type="button"
            onClick={() => applyPreset("gear")}
            className={CHIP}
          >
            Gear
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            setSelected(new Set(groups.flatMap((g) => g.lines.map((l) => l.id))))
          }
          className={CHIP}
        >
          All
        </button>
        <button
          type="button"
          onClick={() => setSelected(new Set())}
          className={CHIP}
        >
          Clear
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className={`${CHIP} ml-auto`}
        >
          Close
        </button>
      </div>

      <div className="space-y-3">
        {groups.map((group) => {
          const groupIds = group.lines.map((l) => l.id);
          const allOn = groupIds.every((id) => selected.has(id));
          const someOn = !allOn && groupIds.some((id) => selected.has(id));
          return (
            <div key={group.code}>
              <label className="flex items-center gap-2 pb-1 border-b border-card-border cursor-pointer">
                <input
                  type="checkbox"
                  checked={allOn}
                  ref={(el) => {
                    if (el) el.indeterminate = someOn;
                  }}
                  onChange={() => toggleGroup(group)}
                  className="accent-steel"
                />
                <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  {group.code} · {group.name}
                </span>
                <span className="ml-auto text-xs font-mono text-white">
                  {formatDollars(group.subtotalCents)}
                </span>
              </label>
              <div className="pt-1">
                {group.lines.map((line) => (
                  <label
                    key={line.id}
                    className="flex items-center gap-2 py-1 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(line.id)}
                      onChange={() => toggleLine(line.id)}
                      className="accent-steel"
                    />
                    {/* The billed description, not the budget row's raw text:
                        what shows here is exactly what the client will read on
                        the invoice. The producer's note is held back and put
                        on hover so nothing is hidden from the producer. */}
                    <span
                      className="text-xs text-white truncate"
                      title={line.note ?? undefined}
                    >
                      {line.description}
                    </span>
                    {line.note && (
                      <span
                        aria-hidden="true"
                        className="text-[10px] text-muted shrink-0"
                      >
                        note
                      </span>
                    )}
                    <span className="ml-auto text-xs font-mono text-muted shrink-0">
                      {formatDollars(line.amountCents)}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={summarize}
          onChange={(e) => setSummarize(e.target.checked)}
          className="accent-steel"
        />
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          One line per category
        </span>
      </label>

      <div className="pt-2 border-t border-card-border space-y-1">
        <div className="flex items-baseline justify-between">
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            This invoice
          </span>
          <span className="text-base font-mono text-white">
            {formatDollars(totalCents)}
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            Unbilled after this
          </span>
          <span className="text-xs font-mono text-muted">
            {formatDollars(reconciliation.remainingAfterCents)} of{" "}
            {formatDollars(approvedRevenueCents)}
          </span>
        </div>
      </div>

      {reconciliation.overBills && (
        <p className="text-[10px] text-amber-400/90">
          This selection bills{" "}
          {formatDollars(Math.abs(reconciliation.remainingAfterCents))} more than
          the contracted value. Check the existing invoices before sending.
        </p>
      )}

      {overLineCap && (
        <p className="text-[10px] text-amber-400/90">
          {lineItems.length} lines selected; an invoice takes{" "}
          {MAX_INVOICE_LINE_ITEMS}. Turn on &ldquo;one line per category&rdquo;
          or select fewer.
        </p>
      )}

      {error && <p className="text-[10px] text-red-400/90">{error}</p>}

      <button
        type="button"
        onClick={createInvoice}
        disabled={submitting || totalCents <= 0 || overLineCap}
        aria-busy={submitting}
        className={SOLID}
      >
        {submitting
          ? "Creating..."
          : `Create invoice · ${formatDollars(totalCents)}`}
      </button>
    </section>
  );
}
