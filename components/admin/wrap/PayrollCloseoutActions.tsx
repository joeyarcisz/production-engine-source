"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PayrollCloseoutState } from "@prisma/client";
import { MONEY_INPUT_PROPS, parseMoneyToCents } from "@/lib/money-input";
import { canTransitionPayrollCloseout } from "@/lib/wrap-status";

/**
 * Moving a payroll closeout through its four states.
 *
 * PayrollCloseoutForm opened one at `open` and nothing could move it. The
 * closeouts page even printed the sequence, "State transitions run open to
 * timecards_final to payroll_issued to closed", next to a card with no control
 * on it. PATCH /api/wrap/payroll-closeouts/[id] enforced
 * `canTransitionPayrollCloseout` and had no caller, so every payroll closeout
 * this product has ever created still reads open.
 *
 * That is the row the wrap cockpit and the archive gate read to decide whether
 * a project is finished, so a job whose payroll was issued and reconciled
 * months ago still counts as outstanding work.
 *
 * Only transitions the shared table allows are rendered, so the UI cannot
 * offer a move the route answers with a 409. `closed` is terminal for payroll,
 * unlike vendor closeout, so a closed row renders nothing.
 *
 * The route stamps timecardsFinalizedAt, payrollIssuedAt, closedAt and
 * closedByUserId itself. A state move sends only the state, deliberately: two
 * places deciding when "issued" happened is how the dates drift apart.
 *
 * Vendor, total paid and notes are a separate save. A closeout is opened at
 * wrap, before the payroll company has cut the checks, so the total is not
 * known until later; with no way to write it after opening, every payroll
 * card read "Total paid --" for good and the wrap packet carried no payroll
 * cost. The route accepted these fields the whole time; this is their caller.
 */

const ALL_STATES: PayrollCloseoutState[] = [
  "open",
  "timecards_final",
  "payroll_issued",
  "closed",
];

const ACTION_LABELS: Record<PayrollCloseoutState, string> = {
  open: "Back to open",
  timecards_final: "Timecards final",
  payroll_issued: "Payroll issued",
  closed: "Close payroll",
};

const ACTION_HELP: Partial<Record<PayrollCloseoutState, string>> = {
  timecards_final: "Every timecard is in and approved. Nothing more to collect.",
  payroll_issued: "The payroll company has cut the checks.",
  closed: "Payroll is reconciled and final. This cannot be undone.",
};

export default function PayrollCloseoutActions({
  closeoutId,
  state,
  payrollVendorName,
  totalPaidCents,
  notes,
}: {
  closeoutId: string;
  state: PayrollCloseoutState;
  payrollVendorName: string | null;
  totalPaidCents: number | null;
  notes: string | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<PayrollCloseoutState | "details" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [vendorName, setVendorName] = useState(payrollVendorName ?? "");
  // The input holds dollars as typed; conversion to integer cents happens
  // once, on save. PayrollCloseout.totalPaidCents is a cents column.
  const [paid, setPaid] = useState(
    totalPaidCents === null ? "" : (totalPaidCents / 100).toFixed(2),
  );
  const [noteDraft, setNoteDraft] = useState(notes ?? "");

  const next = ALL_STATES.filter((to) => canTransitionPayrollCloseout(state, to));
  if (next.length === 0) return null;

  async function patch(body: Record<string, unknown>, key: PayrollCloseoutState | "details") {
    setPending(key);
    setError(null);
    try {
      const response = await fetch(`/api/wrap/payroll-closeouts/${closeoutId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not update this payroll closeout");
      }
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not update this payroll closeout",
      );
    } finally {
      setPending(null);
    }
  }

  function move(to: PayrollCloseoutState) {
    return patch({ state: to }, to);
  }

  function saveDetails() {
    let paidCents: number | null = null;
    if (paid.trim() !== "") {
      paidCents = parseMoneyToCents(paid);
      if (paidCents === null) {
        setError("Total paid must be a number.");
        return;
      }
      if (paidCents < 0) {
        setError("Total paid must be a non-negative dollar amount.");
        return;
      }
    }
    void patch(
      {
        payrollVendorName: vendorName.trim() === "" ? null : vendorName.trim(),
        totalPaidCents: paidCents,
        notes: noteDraft.trim() === "" ? null : noteDraft.trim(),
      },
      "details",
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-2 border-t border-card-border pt-3">
      <div className="flex flex-wrap gap-2">
        {next.map((to) => (
          <button
            key={to}
            type="button"
            onClick={() => move(to)}
            disabled={pending !== null}
            title={ACTION_HELP[to]}
            className="rounded border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 disabled:opacity-50"
          >
            {pending === to ? "Saving..." : ACTION_LABELS[to]}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setEditing((v) => !v);
            setError(null);
          }}
          disabled={pending !== null}
          className="rounded border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-chrome transition-colors hover:text-steel disabled:opacity-50"
        >
          {editing ? "Cancel edit" : "Edit details"}
        </button>
      </div>
      {editing && (
        <div className="flex max-w-2xl flex-col gap-3">
          <div className="flex flex-wrap gap-3">
            <label className="block min-w-[10rem] flex-1">
              <span className="text-[10px] uppercase tracking-widest text-muted">
                Payroll vendor
              </span>
              <input
                type="text"
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
              />
            </label>
            <label className="block min-w-[10rem] flex-1">
              <span className="text-[10px] uppercase tracking-widest text-muted">
                Total paid ($)
              </span>
              <input
                aria-label="payroll-closeout-total-paid"
                {...MONEY_INPUT_PROPS}
                min={0}
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
                className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              Notes
            </span>
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
            />
          </label>
          <button
            type="button"
            onClick={saveDetails}
            disabled={pending !== null}
            className="self-start rounded border border-card-border px-4 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 disabled:opacity-50"
          >
            {pending === "details" ? "Saving..." : "Save details"}
          </button>
        </div>
      )}
      {next.length === 1 && ACTION_HELP[next[0]] && (
        <p className="text-[10px] text-muted">{ACTION_HELP[next[0]]}</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
