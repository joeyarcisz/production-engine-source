"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";

/**
 * Phase 12: Cash position snapshot row + record-new form.
 *
 * Sits at the top of /admin/financials/cashflow. Shows the latest manually
 * recorded cash balance, when it was recorded, and a small inline form to
 * record a new snapshot. The recorded balance feeds the cashflow grid's
 * opening balance, so the running-balance line is anchored to reality
 * instead of starting at $0.
 *
 * v2 will add a QBO bank-pull alongside the manual form. The list will
 * show snapshot history with source chips (manual vs qbo).
 */

interface LatestSnapshot {
  balanceCents: number;
  source: string;
  recordedAt: string; // ISO
  notes: string | null;
}

interface QboLatest {
  cashOnHandCents: number;
  bankAccountCount: number;
  fetchedAt: string; // ISO
  staleAfter: string; // ISO
}

interface Props {
  latest: LatestSnapshot | null;
  qboLatest?: QboLatest | null;
}

const labelClasses =
  "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

function fmtCents(cents: number): string {
  return `$${Math.abs(Math.round(cents / 100)).toLocaleString()}`;
}

function daysSince(iso: string): number {
  return Math.floor(
    (Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000),
  );
}

export default function CashPositionSnapshot({ latest, qboLatest }: Props) {
  const [balanceInput, setBalanceInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [refreshing, setRefreshing] = useState(false);
  const [showForm, setShowForm] = useState(latest == null && qboLatest == null);
  // Snapshot the clock once at mount. Calling Date.now() during render makes the
  // render impure and lets the staleness labels jitter across unrelated re-renders.
  const [now] = useState(() => Date.now());

  async function refreshQbo() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/quickbooks/read-sync", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "Could not refresh the bank balance from QuickBooks. Try again.",
          ),
        );
      }
      setTimeout(() => window.location.reload(), 400);
    } catch (error) {
      // The balance on screen does not change when the pull fails, so the
      // button snapping back to "refresh" reads as "already current". Say it.
      // `status` cannot carry this: its only renderer lives inside the
      // record-a-balance form, which is closed whenever this button is on
      // screen, so setting it here reported nothing at all.
      toast.error(
        displayErrorMessage(
          error,
          "Could not refresh the bank balance from QuickBooks. Try again.",
        ),
      );
      setRefreshing(false);
    }
  }

  async function record() {
    const dollars = parseFloat(balanceInput);
    if (!Number.isFinite(dollars) || dollars < 0) return;
    setSaving(true);
    setStatus("idle");
    try {
      const res = await fetch("/api/admin/cash-position", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ balanceCents: Math.round(dollars * 100) }),
      });
      if (!res.ok) throw new Error("Save failed");
      setStatus("saved");
      // Hard reload so the cashflow grid recomputes against the new opening
      // balance: much simpler than threading client state for the report.
      setTimeout(() => window.location.reload(), 600);
    } catch {
      setStatus("error");
      setSaving(false);
    }
  }

  const manualDays = latest ? daysSince(latest.recordedAt) : null;
  const manualStale = manualDays != null && manualDays > 7;
  const qboMinutesOld = qboLatest
    ? Math.max(
        0,
        Math.floor((now - new Date(qboLatest.fetchedAt).getTime()) / 60000),
      )
    : null;
  const qboStale = qboLatest
    ? new Date(qboLatest.staleAfter).getTime() < now
    : false;

  // Display preference: QBO if we have a snapshot (auto-pulled is more
  // trustworthy than a manually-typed bank balance), manual otherwise.
  const showingQbo = qboLatest != null;

  return (
    <section className="mx-auto max-w-3xl border-y border-card-border py-4">
      <div className="flex items-center gap-3">
        <h2 className={labelClasses}>Bank balance</h2>
        {!showForm && (latest || qboLatest) && (
          <button
            onClick={() => setShowForm(true)}
            className="ml-auto text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
          >
            Enter it myself →
          </button>
        )}
      </div>
      <div className="mt-3 space-y-3">
        {showingQbo && qboLatest ? (
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="text-2xl font-[family-name:var(--font-heading)] tabular-nums text-steel">
              {fmtCents(qboLatest.cashOnHandCents)}
            </p>
            <p
              className={`text-[11px] ${qboStale ? "text-amber-300" : "text-muted/70"}`}
            >
              QBO synced{" "}
              {qboMinutesOld === 0 ? "just now" : `${qboMinutesOld}m ago`}
              {qboStale && ": stale"}
              {` / ${qboLatest.bankAccountCount} bank account${qboLatest.bankAccountCount === 1 ? "" : "s"}`}
            </p>
            <button
              onClick={refreshQbo}
              disabled={refreshing}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-40"
            >
              {refreshing ? "syncing..." : "refresh"}
            </button>
            {latest && (
              <p className="text-[10px] uppercase tracking-widest text-muted/60 w-full">
                manual override: {fmtCents(latest.balanceCents)}, recorded{" "}
                {manualDays === 0 ? "today" : `${manualDays}d ago`}
              </p>
            )}
          </div>
        ) : latest ? (
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="text-2xl font-[family-name:var(--font-heading)] tabular-nums text-steel">
              {fmtCents(latest.balanceCents)}
            </p>
            <p
              className={`text-[11px] ${manualStale ? "text-amber-300" : "text-muted/70"}`}
            >
              recorded{" "}
              {manualDays === 0
                ? "today"
                : `${manualDays} day${manualDays === 1 ? "" : "s"} ago`}
              {manualStale && ": stale"}
            </p>
            <p className="text-[10px] uppercase tracking-widest text-muted/60">
              source: {latest.source}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted">
            No cash balance recorded yet. Connect QuickBooks or enter a bank
            balance below, then check its source and date before relying on it.
          </p>
        )}

        {showForm && (
          <div className="pt-3 border-t border-card-border/30 flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[200px]">
              <p className={labelClasses + " mb-1"}>Current bank balance ($)</p>
              <input
                aria-label="Current bank balance ($)"
                {...MONEY_INPUT_PROPS}
                value={balanceInput}
                onChange={(e) => setBalanceInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") record();
                }}
                placeholder="e.g. 42500"
                className="w-full bg-transparent text-sm text-white px-2 py-1 border-b border-card-border/40 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 placeholder:text-muted/30 tabular-nums"
              />
            </div>
            <button
              onClick={record}
              disabled={!balanceInput || saving}
              className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors disabled:opacity-30 font-[family-name:var(--font-heading)]"
            >
              {saving ? "Saving..." : status === "saved" ? "Saved" : "Record"}
            </button>
            {latest && (
              <button
                onClick={() => setShowForm(false)}
                className="text-[10px] text-muted hover:text-white transition-colors"
              >
                Cancel
              </button>
            )}
            {status === "error" && (
              <span className="text-[10px] text-red-400">Error saving</span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
