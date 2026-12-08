"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { VendorCloseoutState } from "@prisma/client";
import { canTransitionVendorCloseout } from "@/lib/wrap-status";
import { dollarsToCents } from "@/lib/money";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";

/**
 * Reconciling, closing and reopening one vendor closeout.
 *
 * VendorCloseoutForm opened one at `open` and nothing could move it, correct
 * its numbers, or reopen it. PATCH /api/wrap/vendor-closeouts/[id] enforced
 * `canTransitionVendorCloseout` with no caller, and so did
 * POST .../reopen, the endpoint that exists because a vendor invoice arriving
 * after wrap is a normal event this product is supposed to handle.
 *
 * What that cost: every vendor closeout ever created still reads open, so the
 * project's wrap cockpit counts settled purchase orders as outstanding, and
 * the final-invoice and expected-vs-actual figures were whatever was typed at
 * the moment the closeout was opened, before the vendor's real bill arrived.
 * Those are the numbers the variance column on this page is showing.
 *
 * Reopen is its own control because the route requires a reason and refuses
 * without one. `reopened` is deliberately not offered as a PATCH: the route
 * rejects it with a 400 pointing at /reopen, and a button that always fails is
 * worse than no button.
 */

const PATCHABLE_STATES: VendorCloseoutState[] = ["open", "reconciled", "closed"];

const ACTION_LABELS: Record<VendorCloseoutState, string> = {
  open: "Back to open",
  reconciled: "Reconciled",
  closed: "Close out",
  reopened: "Reopen",
};

const ACTION_HELP: Partial<Record<VendorCloseoutState, string>> = {
  reconciled: "The vendor's final invoice matches what was committed, or the difference is explained.",
  closed: "Nothing further is expected from this vendor.",
};

export default function VendorCloseoutActions({
  closeoutId,
  state,
  finalInvoiceCents,
  expectedVsActualCents,
}: {
  closeoutId: string;
  state: VendorCloseoutState;
  finalInvoiceCents: number | null;
  expectedVsActualCents: number | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState("");
  const [finalInvoice, setFinalInvoice] = useState(
    finalInvoiceCents === null ? "" : (finalInvoiceCents / 100).toFixed(2),
  );
  const [variance, setVariance] = useState(
    expectedVsActualCents === null ? "" : (expectedVsActualCents / 100).toFixed(2),
  );

  const next = PATCHABLE_STATES.filter((to) =>
    canTransitionVendorCloseout(state, to),
  );

  async function patch(label: string, body: Record<string, unknown>) {
    setPending(label);
    setError(null);
    try {
      const response = await fetch(`/api/wrap/vendor-closeouts/${closeoutId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not update this closeout");
      }
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update this closeout",
      );
    } finally {
      setPending(null);
    }
  }

  async function saveNumbers(event: React.FormEvent) {
    event.preventDefault();
    let finalCents: number | null = null;
    let varianceCents: number | null = null;
    try {
      finalCents = finalInvoice.trim() === "" ? null : dollarsToCents(finalInvoice.trim());
      varianceCents = variance.trim() === "" ? null : dollarsToCents(variance.trim());
    } catch {
      setError("Amounts must be dollar figures, for example 1250.00");
      return;
    }
    await patch("numbers", {
      finalInvoiceCents: finalCents,
      expectedVsActualCents: varianceCents,
    });
  }

  async function reopen(event: React.FormEvent) {
    event.preventDefault();
    if (!reason.trim()) {
      setError("Reopening needs a reason. It is what the activity log records.");
      return;
    }
    setPending("reopen");
    setError(null);
    try {
      const response = await fetch(
        `/api/wrap/vendor-closeouts/${closeoutId}/reopen`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ reason: reason.trim() }),
        },
      );
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not reopen this closeout");
      }
      setReopening(false);
      setReason("");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not reopen this closeout",
      );
    } finally {
      setPending(null);
    }
  }

  const buttonClass =
    "rounded border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 disabled:opacity-50";
  const fieldClass =
    "mt-1 w-full rounded border border-card-border bg-transparent px-2 py-1 text-sm text-steel";

  return (
    <div className="mt-4 flex flex-col gap-3 border-t border-card-border pt-3">
      {editing ? (
        <form onSubmit={saveNumbers} className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              Final invoice
            </span>
            <input
              {...MONEY_INPUT_PROPS}
              value={finalInvoice}
              onChange={(event) => setFinalInvoice(event.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              Expected vs actual
            </span>
            <input
              {...MONEY_INPUT_PROPS}
              value={variance}
              onChange={(event) => setVariance(event.target.value)}
              className={fieldClass}
            />
          </label>
          <button type="submit" disabled={pending !== null} className={buttonClass}>
            {pending === "numbers" ? "Saving..." : "Save"}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setError(null);
            }}
            disabled={pending !== null}
            className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted hover:text-steel disabled:opacity-50"
          >
            Cancel
          </button>
        </form>
      ) : reopening ? (
        <form onSubmit={reopen} className="flex flex-col gap-2">
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              Why is this reopening
            </span>
            <input
              type="text"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              placeholder="Late invoice for the second grip truck day"
              className={fieldClass}
            />
          </label>
          <div className="flex items-center gap-3">
            <button type="submit" disabled={pending !== null} className={buttonClass}>
              {pending === "reopen" ? "Reopening..." : "Reopen"}
            </button>
            <button
              type="button"
              onClick={() => {
                setReopening(false);
                setError(null);
              }}
              disabled={pending !== null}
              className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted hover:text-steel disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {next.map((to) => (
            <button
              key={to}
              type="button"
              onClick={() => patch(to, { state: to })}
              disabled={pending !== null}
              title={ACTION_HELP[to]}
              className={buttonClass}
            >
              {pending === to ? "Saving..." : ACTION_LABELS[to]}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setEditing(true)}
            disabled={pending !== null}
            className={buttonClass}
          >
            Edit amounts
          </button>
          {state === "closed" && (
            <button
              type="button"
              onClick={() => setReopening(true)}
              disabled={pending !== null}
              className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel disabled:opacity-50"
            >
              Reopen
            </button>
          )}
        </div>
      )}
      {state === "closed" && !reopening && !editing && (
        <p className="text-[10px] text-muted">
          A vendor invoice arriving after wrap is normal. Reopening asks for a
          reason and puts this back into reconciliation.
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
