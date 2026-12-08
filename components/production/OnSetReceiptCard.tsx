"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { dollarsToCents } from "@/lib/money";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import ReceiptCaptureField, {
  type ReceiptDraft,
} from "@/components/production/ReceiptCaptureField";

/**
 * The on-set page's one big button: snap a receipt, let AI draft it, confirm
 * and save. A phone-first cousin of ReimbursablesPanel's own form (same two
 * routes, same shared ReceiptCaptureField), cut down to the fields a producer
 * standing on a shoot day actually needs to check before saving: what, how
 * much, and which budget line. Category, markup and a typed-in date are the
 * Money desk's job, not a thumb's.
 */

export interface OnSetBudgetLine {
  id: string;
  category: string;
  description: string;
}

/** A crew member on this job who might have paid for something out of pocket. */
export interface OnSetCrewMember {
  id: string;
  name: string;
  role: string;
}

/** The card charge a receipt is being snapped for (OnSetMissingReceipts). */
export interface OnSetCharge {
  transactionId: string;
  amountCents: number;
  description: string;
  /** YYYY-MM-DD */
  date: string;
  suggestedBudgetLineItemId?: string | null;
}

export default function OnSetReceiptCard({
  projectId,
  budgetLines,
  charge,
  crew = [],
  onDone,
}: {
  projectId: string;
  budgetLines: OnSetBudgetLine[];
  /** The job's crew, for "who paid?" when it was not the company. */
  crew?: OnSetCrewMember[];
  /** When set, the receipt is for this card charge: its amount is fixed and the two are linked on save. */
  charge?: OnSetCharge;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState(charge ? (charge.amountCents / 100).toFixed(2) : "");
  const [vendorName, setVendorName] = useState(charge?.description ?? "");
  const [budgetLineItemId, setBudgetLineItemId] = useState(charge?.suggestedBudgetLineItemId ?? "");
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [incurredAt, setIncurredAt] = useState<string | null>(charge?.date ?? null);
  const [readTotal, setReadTotal] = useState<number | null>(null);
  const [aiExtracted, setAiExtracted] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // "" is the company's card or cash; "crew:<id>" a crew member; "other" a name typed in.
  const [paidBy, setPaidBy] = useState("");
  const [paidByOther, setPaidByOther] = useState("");
  const [warning, setWarning] = useState<string | null>(null);
  // Bumped on a successful save to remount ReceiptCaptureField, clearing its
  // own "view uploaded receipt" link along with the rest of the form.
  const [receiptFieldKey, setReceiptFieldKey] = useState(0);

  function handleDraft(result: {
    draft: ReceiptDraft | null;
    receiptUrl: string;
    aiExtracted: unknown;
  }) {
    setOpen(true);
    setSaved(false);
    setReceiptUrl(result.receiptUrl);
    const draft = result.draft;
    if (draft) {
      if (draft.vendorName) setVendorName(draft.vendorName);
      if (draft.totalCents !== null && draft.totalCents !== undefined) {
        // A receipt for a card charge keeps the charge's amount: that is what
        // left the bank (a tip, say, is on the charge and not the slip).
        if (charge) setReadTotal(draft.totalCents);
        else setAmount((draft.totalCents / 100).toFixed(2));
      }
      if (draft.date && !charge) setIncurredAt(draft.date);
      if (draft.description) setDescription(draft.description);
      if (draft.suggestedBudgetLineItemId) {
        setBudgetLineItemId(draft.suggestedBudgetLineItemId);
      }
    }
    setAiExtracted(result.aiExtracted ?? null);
  }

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
    if (!description.trim()) {
      setError("Say what this was for.");
      return;
    }
    if (paidBy === "other" && !paidByOther.trim()) {
      setError("Say who paid for it.");
      return;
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
            description: description.trim(),
            amountCents,
            vendorName: vendorName.trim() || null,
            incurredAt: incurredAt ? `${incurredAt}T00:00:00.000Z` : null,
            receiptUrl,
            budgetLineItemId: budgetLineItemId || null,
            aiExtracted,
            bankTransactionId: charge?.transactionId ?? null,
            paidByProjectCrewId: paidBy.startsWith("crew:") ? paidBy.slice("crew:".length) : null,
            paidByName: paidBy === "other" ? paidByOther.trim() : null,
          }),
        },
      );
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not save this receipt");
      }
      const result = (await response.json().catch(() => ({}))) as { warning?: string | null };
      setWarning(result.warning ?? null);
      setDescription("");
      setAmount("");
      setVendorName("");
      setBudgetLineItemId("");
      setIncurredAt(null);
      setReceiptUrl(null);
      setAiExtracted(null);
      setOpen(false);
      setSaved(true);
      setReceiptFieldKey((key) => key + 1);
      setReadTotal(null);
      setPaidBy("");
      setPaidByOther("");
      router.refresh();
      if (!result.warning) onDone?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this receipt");
    } finally {
      setBusy(false);
    }
  }

  const fieldClass =
    "mt-1 w-full min-h-[44px] rounded border border-card-border bg-transparent px-3 py-2 text-base text-steel";
  const labelClass = "text-[10px] uppercase tracking-widest text-muted";

  return (
    <div className="space-y-3">
      <ReceiptCaptureField
        key={receiptFieldKey}
        projectId={projectId}
        onDraft={handleDraft}
        buttonLabel={charge ? "Snap its receipt" : "Snap a receipt"}
        hint={
          charge
            ? "The amount and date come from the card charge. Check the budget line and save."
            : "AI reads the vendor, total and date. Check them, pick a budget line, and save."
        }
      />
      {saved && !open && !warning && (
        <p role="status" className="text-xs text-green-300">Receipt saved.</p>
      )}
      {warning && (
        <p role="alert" className="text-xs text-amber-300">{warning}</p>
      )}
      {open && (
        <form
          onSubmit={submit}
          className="space-y-3 rounded-md border border-card-border bg-card p-4"
        >
          <label className="block">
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
          <div className="grid gap-3 grid-cols-2">
            <label className="block">
              <span className={labelClass}>Amount</span>
              <input
                {...MONEY_INPUT_PROPS}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
                readOnly={Boolean(charge)}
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
          </div>
          <label className="block">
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
          </label>
          {!charge ? (
            <label className="block">
              <span className={labelClass}>Who paid?</span>
              <select value={paidBy} onChange={(event) => setPaidBy(event.target.value)} className={fieldClass}>
                <option value="">The company&apos;s card or cash</option>
                {crew.map((member) => (
                  <option key={member.id} value={`crew:${member.id}`}>
                    {member.name}, out of pocket
                  </option>
                ))}
                <option value="other">Someone else, out of pocket</option>
              </select>
            </label>
          ) : null}
          {paidBy === "other" ? (
            <label className="block">
              <span className={labelClass}>Their name</span>
              <input
                type="text"
                value={paidByOther}
                onChange={(event) => setPaidByOther(event.target.value)}
                maxLength={200}
                className={fieldClass}
              />
            </label>
          ) : null}
          {paidBy ? <p className="text-xs text-muted">It goes on the job&apos;s books, and on the list of what the job owes back.</p> : null}
          {charge && readTotal !== null && readTotal !== charge.amountCents && (
            <p className="text-xs text-muted">
              The slip reads ${(readTotal / 100).toFixed(2)}; the card was charged $
              {(charge.amountCents / 100).toFixed(2)}, which is what goes on the books.
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs text-red-300">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] flex-1 rounded border border-steel bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black transition-colors hover:bg-white disabled:opacity-50"
            >
              {busy ? "Saving..." : "Save receipt"}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onDone?.();
              }}
              disabled={busy}
              className="min-h-[44px] rounded border border-card-border px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-muted"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
