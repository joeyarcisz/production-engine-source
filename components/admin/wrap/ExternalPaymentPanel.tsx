"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { MONEY_INPUT_PROPS, parseMoneyToCents } from "@/lib/money-input";
import { revealField } from "@/lib/reveal-field";

/**
 * Records cash this workspace collected outside Production Engine's invoicing.
 *
 * Collapsed to a single explanatory line until there is something to show or
 * the producer opens the form. No modal: the form expands in place.
 */

const METHODS = [
  ["quickbooks", "QuickBooks"],
  ["check", "Check"],
  ["ach", "ACH"],
  ["card", "Card"],
  ["cash", "Cash"],
  ["other", "Other"],
] as const;

type Method = (typeof METHODS)[number][0];

interface Payment {
  id: string;
  amountCents: number;
  method: Method;
  reference: string | null;
  paidAt: string | null;
  recordedAt: string;
}

/**
 * Client-safe cents formatter. Deliberately not imported from
 * lib/project-financials: that module imports prisma at top level, so
 * importing it here would drag the server database stack into the client
 * bundle.
 */
function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function methodLabel(method: Method): string {
  return METHODS.find(([value]) => value === method)?.[1] ?? "Other";
}

export default function ExternalPaymentPanel({
  projectId,
  initialPayments,
}: {
  projectId: string;
  /**
   * Rendered by the server on first paint. The list used to be fetched from a
   * mount effect, which is both a wasted round trip on a page that already
   * reads this project's money and a setState-in-effect lint error. Writes
   * still re-read through load() below, which is an event handler, not an
   * effect.
   */
  initialPayments: Payment[];
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [payments, setPayments] = useState<Payment[]>(initialPayments);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method>("quickbooks");
  const [reference, setReference] = useState("");
  const [status, setStatus] = useState<"idle" | "sending">("idle");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/external-payments`,
        { cache: "no-store", credentials: "include" },
      );
      if (!res.ok) throw new Error("re-read failed");
      const data = (await res.json()) as { payments: Payment[] };
      setPayments(data.payments);
    } catch {
      // load() only runs after a write landed, so a failed re-read means the
      // list below is now stale against money that did change. Saying so beats
      // showing a total that quietly disagrees with the tiles above.
      setError(
        "That went through, but this list could not be refreshed. Reload the page to see the current total.",
      );
    }
  }, [projectId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const amountCents = parseMoneyToCents(amount);
    if (amountCents === null || amountCents <= 0) {
      setError("Enter an amount greater than zero.");
      revealField(document.getElementById("external-payment-amount"));
      return;
    }

    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/external-payments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            amountCents,
            method,
            reference: reference.trim() || null,
          }),
        },
      );
      if (!res.ok) {
        const body: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Could not record that payment");
      }
      setAmount("");
      setReference("");
      setOpen(false);
      await load();
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not record that payment",
      );
    } finally {
      setStatus("idle");
    }
  }

  async function remove(payment: Payment) {
    const ok = await confirm({
      message: `Remove the ${formatCents(payment.amountCents)} ${methodLabel(payment.method)} payment? This project's collected total drops by that amount.`,
    });
    if (!ok) return;

    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/external-payments/${payment.id}`,
        { method: "DELETE", credentials: "include" },
      );
      if (!res.ok) throw new Error();
      await load();
      router.refresh();
    } catch {
      setError("Could not remove that payment.");
    }
  }

  const total = payments.reduce((sum, item) => sum + item.amountCents, 0);

  return (
    <section className="border border-card-border rounded-md bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Collected outside Production Engine
          </h3>
          <p className="mt-1 text-xs text-muted">
            {payments.length > 0
              ? `${formatCents(total)} recorded from your accounting package, checks, or transfers.`
              : "Billed this job straight out of QuickBooks, or took a check? Record it here so this project's money is accurate."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 font-[family-name:var(--font-heading)]"
        >
          {open ? "Cancel" : "Record a payment"}
        </button>
      </div>

      {/*
        The teaching line. Producers reasonably assume this page reflects every
        dollar, and it cannot see money that was never billed from here.
      */}
      <p className="mt-2 text-xs text-muted">
        Money billed and collected somewhere else leaves no trace in here, so
        the tiles above read $0 collected on a job that is fully paid.
        Recording it writes both halves at once, the billing and the receipt,
        so this project stops asking you to invoice work the client already
        paid for. This records history only. Nothing is sent and no money
        moves.
      </p>

      {open ? (
        <form
          onSubmit={submit}
          className="mt-4 grid gap-3 sm:grid-cols-[140px_150px_minmax(0,1fr)_auto] sm:items-end"
        >
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              Amount
            </span>
            <input
              {...MONEY_INPUT_PROPS}
              id="external-payment-amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="8000.00"
              className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              How
            </span>
            <select
              value={method}
              onChange={(event) => setMethod(event.target.value as Method)}
              className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
            >
              {METHODS.map(([value, label]) => (
                <option key={value} value={value} className="bg-card">
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              Reference (optional)
            </span>
            <input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="Invoice number, check number"
              className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={status === "sending"}
            className="border border-steel bg-steel px-4 py-2 text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            {status === "sending" ? "Saving" : "Record"}
          </button>
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-xs text-red-300">
          {error}
        </p>
      ) : null}

      {payments.length > 0 ? (
        <ul className="mt-4 divide-y divide-card-border/50 border-t border-card-border/50">
          {payments.map((payment) => (
            <li
              key={payment.id}
              className="flex flex-wrap items-baseline justify-between gap-3 py-3"
            >
              <div className="min-w-0">
                <p className="text-sm text-steel">
                  {formatCents(payment.amountCents)}{" "}
                  <span className="text-muted">
                    via {methodLabel(payment.method)}
                  </span>
                </p>
                {payment.reference ? (
                  <p className="mt-0.5 truncate text-xs text-muted">
                    {payment.reference}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => remove(payment)}
                className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-red-300 font-[family-name:var(--font-heading)]"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {ConfirmDialogEl}
    </section>
  );
}
