"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatCents } from "@/lib/money";
import type { OwedToCrew } from "@/lib/crew-owed";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

const quietButton =
  "min-h-[44px] rounded border border-card-border px-3 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted hover:text-steel disabled:opacity-50";

function day(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

/**
 * What the job owes back to crew who paid out of pocket, one row per person.
 * "Paid back" settles everything listed for them, with an optional note on
 * how (Zelle, cash); it books nothing, since the receipts already did.
 */
export default function OnSetOwedToCrew({ projectId, owed }: { projectId: string; owed: OwedToCrew[] }) {
  const router = useRouter();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const total = owed.reduce((sum, person) => sum + person.totalCents, 0);

  async function paidBack(person: OwedToCrew) {
    setBusy(person.key);
    setError(null);
    try {
      const response = await fetch(`/api/production/projects/${projectId}/reimbursables/paid-back`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ receiptIds: person.receipts.map((r) => r.id), paidBack: true, note: note.trim() || null }),
      });
      if (!response.ok) throw new ApiMessageError(await readApiError(response, "That did not save. Try again."));
      setOpenKey(null);
      setNote("");
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "That did not save. Try again."));
    } finally {
      setBusy(null);
    }
  }

  if (owed.length === 0) return null;
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">Owed back to crew</h2>
        <p className="text-xs text-muted">
          <span className="tabular-nums text-steel">{formatCents(total)}</span>
        </p>
      </div>
      <ul className="divide-y divide-card-border border-y border-card-border">
        {owed.map((person) => (
          <li key={person.key} className="py-3">
            <button
              type="button"
              onClick={() => setOpenKey(openKey === person.key ? null : person.key)}
              aria-expanded={openKey === person.key}
              className="paper-bare flex min-h-[44px] w-full items-center justify-between gap-3 p-0 text-left"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm text-steel">{person.name}</span>
                <span className="block text-xs text-muted">
                  {person.receipts.length} receipt{person.receipts.length === 1 ? "" : "s"} paid out of pocket
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-sm text-steel">{formatCents(person.totalCents)}</span>
            </button>
            {openKey === person.key ? (
              <div className="mt-3 space-y-3">
                <ul className="space-y-1 text-xs text-muted">
                  {person.receipts.map((receipt) => (
                    <li key={receipt.id} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">
                        {day(receipt.date)}, {receipt.vendorName ? `${receipt.vendorName}: ` : ""}
                        {receipt.description}
                      </span>
                      <span className="shrink-0 tabular-nums">{formatCents(receipt.amountCents)}</span>
                    </li>
                  ))}
                </ul>
                <label className="block">
                  <span className="text-[10px] uppercase tracking-widest text-muted">How it was paid back (optional)</span>
                  <input
                    type="text"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={500}
                    placeholder="Zelle, Friday"
                    className="mt-1 w-full min-h-[44px] rounded border border-card-border bg-transparent px-3 py-2 text-base text-steel"
                  />
                </label>
                <button type="button" onClick={() => void paidBack(person)} disabled={busy !== null} className={quietButton}>
                  {busy === person.key ? "Saving..." : `Paid ${person.name} back ${formatCents(person.totalCents)}`}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      ) : null}
    </section>
  );
}
