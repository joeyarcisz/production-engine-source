"use client";

import { useState } from "react";
import OnSetReceiptCard, { type OnSetBudgetLine, type OnSetCharge } from "@/components/production/OnSetReceiptCard";
import OnSetNoReceipt from "@/components/production/OnSetNoReceipt";

export type OnSetMissingCharge = OnSetCharge & { why: "coded" | "shoot" };

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

function day(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

/**
 * Card charges on this job with no receipt yet, newest first. Tapping one
 * opens the receipt camera for that charge: the amount and date come from the
 * bank, and saving links the two so the purchase counts once on the books.
 * One with no receipt to snap takes a note saying why (OnSetNoReceipt).
 */
export default function OnSetMissingReceipts({
  projectId,
  charges,
  totalCents,
  budgetLines,
}: {
  projectId: string;
  charges: OnSetMissingCharge[];
  totalCents: number;
  budgetLines: OnSetBudgetLine[];
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? charges : charges.slice(0, 6);

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
          Card charges with no receipt
        </h2>
        {charges.length > 0 ? (
          <p className="text-xs text-muted">
            {charges.length}, <span className="tabular-nums text-steel">{money(totalCents)}</span>
          </p>
        ) : null}
      </div>
      {charges.length === 0 ? (
        <p className="text-xs text-muted">Every card charge on this job has its receipt.</p>
      ) : (
        <ul className="divide-y divide-card-border border-y border-card-border">
          {shown.map((charge) => (
            <li key={charge.transactionId} className="py-3">
              <button
                type="button"
                onClick={() => setOpenId(openId === charge.transactionId ? null : charge.transactionId)}
                aria-expanded={openId === charge.transactionId}
                className="paper-bare flex min-h-[44px] w-full items-center justify-between gap-3 p-0 text-left"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm text-steel">{charge.description}</span>
                  <span className="block text-xs text-muted">
                    {day(charge.date)}
                    {charge.why === "shoot" ? ", not sorted yet" : ""}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-sm text-steel">{money(charge.amountCents)}</span>
              </button>
              {openId === charge.transactionId ? (
                <div className="mt-3 space-y-3">
                  <OnSetReceiptCard
                    projectId={projectId}
                    budgetLines={budgetLines}
                    charge={charge}
                    onDone={() => setOpenId(null)}
                  />
                  <OnSetNoReceipt projectId={projectId} charge={charge} budgetLines={budgetLines} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {charges.length > shown.length || showAll ? (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="paper-bare p-0 text-[10px] uppercase tracking-widest text-muted hover:text-steel"
        >
          {showAll ? "Show fewer" : `Show all ${charges.length}`}
        </button>
      ) : null}
    </section>
  );
}
