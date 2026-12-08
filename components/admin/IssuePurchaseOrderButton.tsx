"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import { dollarsToCents, MoneyError } from "@/lib/money";

export default function IssuePurchaseOrderButton({
  commitmentId,
  suggestedAmountDollars,
}: {
  commitmentId: string;
  suggestedAmountDollars?: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(
    suggestedAmountDollars != null ? String(suggestedAmountDollars) : "",
  );
  const [notes, setNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function stop(event: React.SyntheticEvent) {
    // Card-level Link wraps this control; keep clicks from bubbling into it.
    event.preventDefault();
    event.stopPropagation();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    setError(null);
    let amountCents: number;
    try {
      amountCents = dollarsToCents(amount);
    } catch (parseError) {
      setError(
        parseError instanceof MoneyError
          ? "Enter a valid dollar amount"
          : "Enter a valid dollar amount",
      );
      return;
    }
    if (amountCents <= 0) {
      setError("Amount must be greater than $0");
      return;
    }
    setSending(true);
    const response = await fetch("/api/purchase-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commitmentId,
        amountCents,
        notes: notes.trim() || undefined,
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "Could not issue purchase order");
      setSending(false);
      return;
    }
    setSending(false);
    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={(event) => {
          stop(event);
          setOpen(true);
        }}
        className="rounded-sm border border-card-border px-2.5 py-1 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-[#2f6b7a]/60 hover:text-[#2f6b7a] font-[family-name:var(--font-heading)]"
      >
        Issue PO
      </button>
    );
  }

  return (
    <form
      onSubmit={submit}
      onClick={stop}
      className="w-full max-w-[220px] space-y-2 rounded-sm border border-card-border bg-black/30 p-3 text-left"
    >
      <label className="block">
        <span className="text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          PO amount ($)
        </span>
        <input
          {...MONEY_INPUT_PROPS}
          min="0"
          required
          autoFocus
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          className="mt-1 w-full rounded-sm border border-card-border bg-transparent px-2 py-1.5 text-sm text-steel"
        />
      </label>
      <label className="block">
        <span className="text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Notes (optional)
        </span>
        <input
          type="text"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          className="mt-1 w-full rounded-sm border border-card-border bg-transparent px-2 py-1.5 text-sm text-steel"
        />
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={sending}
          className="flex-1 rounded-sm bg-[#2f6b7a] px-2.5 py-1.5 text-[10px] uppercase tracking-widest text-black transition-colors hover:opacity-85 disabled:opacity-50 font-[family-name:var(--font-heading)]"
        >
          {sending ? "Issuing..." : "Issue"}
        </button>
        <button
          type="button"
          onClick={(event) => {
            stop(event);
            setOpen(false);
            setError(null);
          }}
          className="rounded-sm border border-card-border px-2.5 py-1.5 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
        >
          Cancel
        </button>
      </div>
      {error && <p className="text-[10px] text-[#7e2f2f]">{error}</p>}
    </form>
  );
}
