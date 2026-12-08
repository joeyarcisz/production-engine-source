"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { dollarsToCents } from "@/lib/money";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import { formatInvoiceCents } from "@/lib/invoice-display";
import { reimbursableBilledCents } from "@/lib/invoice-actions";
import {
  EXAMPLE_ROW_HINT,
  EXAMPLE_ROW_LABEL,
  isSyntheticMoneyProject,
  sumRealProjectCents,
  type ExampleProjectRef,
} from "@/lib/example-project";
import ReceiptCaptureField from "@/components/production/ReceiptCaptureField";

/**
 * Recording money spent out of pocket on a project so it can be billed back.
 *
 * POST /api/production/projects/[id]/reimbursables was written, validated and
 * tenant-scoped, and no screen in the product called it. Nothing could create
 * a ReimbursableExpense, which made the consequence visible in a place a
 * producer would read as a bug in the invoicing:
 * `invoiceActionAvailability` in lib/invoice-actions.ts offers a
 * "reimbursement" invoice and permanently refuses it with "No unbilled
 * reimbursable expenses". The financial summary's `unbilledReimbursableCents`
 * could only ever be zero.
 *
 * Billing a client back for a parking lot, a permit fee or a courier is
 * ordinary production work, so the list is shown alongside the form rather
 * than behind it, with the invoice each expense landed on where it exists.
 *
 * Amounts are entered in dollars and sent as cents, the repo's money contract.
 * Markup is a percent on the expense itself because that is the column the
 * line-item builder reads, and the unbilled total here runs through that
 * builder's own rule (`reimbursableBilledCents`) so the number on this panel
 * and the invoice line written later cannot disagree.
 *
 * There is no edit or delete: the route pair is GET and POST only, and
 * ReimbursableExpense.deletedAt has no writer anywhere. Rather than a control
 * that cannot work, this says so.
 *
 * The unbilled figure follows SYNTHETIC_MONEY_RULE: it is a claim about the
 * producer's business, so an expense on the guided example project does not
 * reach it, while the rows themselves stay listed and tagged.
 */

export interface ReimbursableRow {
  id: string;
  description: string;
  amountCents: number;
  category: string | null;
  vendorName: string | null;
  /** ISO day, or null. */
  incurredAt: string | null;
  markupPercent: number | null;
  /** The invoice this was billed on, when it has been billed. */
  invoiceNumber: string | null;
  receiptUrl?: string | null;
  budgetLineItemId?: string | null;
}

export interface ReimbursableBudgetLineOption {
  id: string;
  category: string;
  description: string;
}

export default function ReimbursablesPanel({
  projectId,
  project,
  reimbursables,
  budgetLines = [],
}: {
  projectId: string;
  /** The project these expenses hang off, for the fixture-money rule. */
  project: ExampleProjectRef;
  reimbursables: ReimbursableRow[];
  /** This project's budget lines, offered as the receipt-coding suggestion pool. */
  budgetLines?: ReimbursableBudgetLineOption[];
}) {
  const router = useRouter();
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [category, setCategory] = useState("");
  const [incurredAt, setIncurredAt] = useState("");
  const [markup, setMarkup] = useState("");
  const [budgetLineItemId, setBudgetLineItemId] = useState("");
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [aiExtracted, setAiExtracted] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bumped on a successful save to remount ReceiptCaptureField, clearing its
  // own "view uploaded receipt" link and any read error along with the form.
  const [receiptFieldKey, setReceiptFieldKey] = useState(0);

  function handleReceiptDraft(result: {
    draft: {
      vendorName: string | null;
      totalCents: number | null;
      date: string | null;
      description: string | null;
      suggestedBudgetLineItemId: string | null;
    } | null;
    receiptUrl: string;
    aiExtracted: unknown;
  }) {
    setReceiptUrl(result.receiptUrl);
    const draft = result.draft;
    if (draft) {
      if (draft.vendorName) setVendorName(draft.vendorName);
      if (draft.totalCents !== null && draft.totalCents !== undefined) {
        setAmount((draft.totalCents / 100).toFixed(2));
      }
      if (draft.date) setIncurredAt(draft.date);
      if (draft.description) setDescription(draft.description);
      if (draft.suggestedBudgetLineItemId) {
        setBudgetLineItemId(draft.suggestedBudgetLineItemId);
      }
    }
    setAiExtracted(result.aiExtracted ?? null);
  }

  const isFixture = isSyntheticMoneyProject(project);
  const unbilled = reimbursables.filter((row) => row.invoiceNumber === null);
  // Every row here belongs to one project, so this is all or nothing: on the
  // guided example the total is zero and the rows carry the tag instead.
  const unbilledCents = sumRealProjectCents(
    unbilled,
    () => project,
    (row) => reimbursableBilledCents(row.amountCents, row.markupPercent),
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    let amountCents: number;
    try {
      amountCents = dollarsToCents(amount.trim());
    } catch {
      setError("Amount must be a dollar figure, for example 84.50");
      return;
    }
    if (amountCents <= 0) {
      setError("An expense has to be more than zero.");
      return;
    }
    let markupPercent: number | null = null;
    if (markup.trim() !== "") {
      const parsed = Number(markup.trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000) {
        setError("Markup is a percent between 0 and 1000.");
        return;
      }
      markupPercent = parsed;
    }

    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/production/projects/${projectId}/reimbursables`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            description,
            amountCents,
            vendorName: vendorName.trim() || null,
            category: category.trim() || null,
            // The route validates an ISO instant with an offset, so a date-only
            // input is sent as UTC midnight the way the pre-pro forms do.
            incurredAt: incurredAt ? `${incurredAt}T00:00:00.000Z` : null,
            markupPercent,
            receiptUrl,
            budgetLineItemId: budgetLineItemId || null,
            aiExtracted,
          }),
        },
      );
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not record this expense");
      }
      setDescription("");
      setAmount("");
      setVendorName("");
      setCategory("");
      setIncurredAt("");
      setMarkup("");
      setBudgetLineItemId("");
      setReceiptUrl(null);
      setAiExtracted(null);
      setReceiptFieldKey((key) => key + 1);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not record this expense",
      );
    } finally {
      setBusy(false);
    }
  }

  const fieldClass =
    "mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel";
  const labelClass = "text-[10px] uppercase tracking-widest text-muted";

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
          Reimbursable expenses
        </h2>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          {isFixture ? (
            <span title={EXAMPLE_ROW_HINT}>{EXAMPLE_ROW_LABEL}</span>
          ) : unbilled.length === 0 ? (
            "nothing waiting to bill"
          ) : (
            `${formatInvoiceCents(unbilledCents)} unbilled`
          )}
        </span>
      </div>
      <p className="text-xs text-muted">
        Money spent out of pocket on this job: parking, permit fees, couriers,
        a run to the hardware store. Recording it here is what makes the
        Reimbursement invoice available on this page.
      </p>

      <div className="space-y-2">
        <span className={labelClass}>Add receipt</span>
        <ReceiptCaptureField
          key={receiptFieldKey}
          projectId={projectId}
          onDraft={handleReceiptDraft}
        />
      </div>

      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className={labelClass}>What was bought</span>
          <input
            type="text"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            required
            maxLength={500}
            placeholder="Parking, three vehicles, day 2"
            className={fieldClass}
          />
        </label>
        <label className="block">
          <span className={labelClass}>Amount</span>
          <input
            {...MONEY_INPUT_PROPS}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
            className={fieldClass}
          />
        </label>
        <label className="block">
          <span className={labelClass}>Date incurred</span>
          <input
            type="date"
            value={incurredAt}
            onChange={(event) => setIncurredAt(event.target.value)}
            className={fieldClass}
          />
        </label>
        <label className="block">
          <span className={labelClass}>Paid to</span>
          <input
            type="text"
            value={vendorName}
            onChange={(event) => setVendorName(event.target.value)}
            maxLength={200}
            className={fieldClass}
          />
        </label>
        <label className="block">
          <span className={labelClass}>Category</span>
          <input
            type="text"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            maxLength={100}
            className={fieldClass}
          />
        </label>
        <label className="block sm:col-span-2">
          <span className={labelClass}>Budget line (optional)</span>
          <select
            value={budgetLineItemId}
            onChange={(event) => setBudgetLineItemId(event.target.value)}
            className={fieldClass}
          >
            <option value="">Not coded to a budget line</option>
            {budgetLines.map((line) => (
              <option key={line.id} value={line.id}>
                {line.category} ({line.description})
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[10px] text-muted">
            Coding this books the expense as actual spend against that line.
          </span>
        </label>
        <label className="block">
          <span className={labelClass}>Markup percent (optional)</span>
          <input
            type="text"
            inputMode="decimal"
            value={markup}
            onChange={(event) => setMarkup(event.target.value)}
            placeholder="15"
            className={fieldClass}
          />
          <span className="mt-1 block text-[10px] text-muted">
            Applied when this is billed, so the invoice line reads the marked-up
            figure.
          </span>
        </label>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="rounded border border-steel bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white disabled:opacity-50"
          >
            {busy ? "Recording..." : "Record expense"}
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}

      {reimbursables.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-card-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card-border text-left text-chrome">
                <th scope="col" className="px-4 py-2">What</th>
                <th scope="col" className="py-2 text-right">Amount</th>
                <th scope="col" className="py-2">Incurred</th>
                <th scope="col" className="py-2 pr-4">Billed on</th>
              </tr>
            </thead>
            <tbody>
              {reimbursables.map((row) => (
                <tr key={row.id} className="border-b border-card-border last:border-0">
                  <td className="px-4 py-2 text-steel">
                    {row.description}
                    {row.vendorName && (
                      <span className="text-muted"> · {row.vendorName}</span>
                    )}
                  </td>
                  <td className="py-2 text-right tabular-nums text-steel">
                    {formatInvoiceCents(
                      reimbursableBilledCents(row.amountCents, row.markupPercent),
                    )}
                  </td>
                  <td className="py-2 text-muted">{row.incurredAt ?? "--"}</td>
                  <td className="py-2 pr-4 text-muted">
                    {row.invoiceNumber ?? "Not billed"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
