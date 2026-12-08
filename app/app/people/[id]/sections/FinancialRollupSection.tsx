import { formatCents } from "@/lib/people/detail-loader";
import CollapsedSectionStrip from "./CollapsedSectionStrip";

/**
 * Financial continuity rollup. Sourced ONLY from CommitmentLedgerEntry
 * (spec invariant: never from Standing rates). In Phase 2b the ledger
 * is empty in production so every cell displays $0; once Phase 4+ wire
 * up the ledger writers, this surface populates automatically.
 *
 * Spec: docs/architecture/people-domain-spec.md section 9.
 */
export default function FinancialRollupSection({
  rollup,
}: {
  rollup: {
    projectedCents: number;
    committedCents: number;
    invoicedCents: number;
    paidCents: number;
    owedCents: number;
    paidIsFromQuickBooks: boolean;
    paidSyncedAt: string | null;
  };
}) {
  const hasQbPaid = rollup.paidIsFromQuickBooks && rollup.paidCents > 0;
  // Crew-side ledger actuals (Phase 4+). A non-QB paid value also counts as a
  // real ledger figure once the CommitmentLedgerEntry writers exist.
  const hasLedgerActuals =
    rollup.projectedCents !== 0 ||
    rollup.committedCents !== 0 ||
    rollup.invoicedCents !== 0 ||
    rollup.owedCents !== 0 ||
    (rollup.paidCents !== 0 && !rollup.paidIsFromQuickBooks);

  // Truly empty: no QuickBooks money and no crew ledger. Keep the compact
  // collapsed strip (doctrine: empty sections do not render as full cards).
  if (!hasQbPaid && !hasLedgerActuals) {
    return (
      <CollapsedSectionStrip title="Payment history" emptyIndicator="no history yet">
        <p>
          No booking-side payment history yet, and no QuickBooks payments on
          file for this Person. Crew-side numbers populate as booked costs
          are written by the booking, invoicing, and payment surfaces.
        </p>
      </CollapsedSectionStrip>
    );
  }

  // QuickBooks money on file but no crew ledger yet: show the real lifetime-
  // paid figure with its source, NOT the five-cell grid (which would read
  // Invoiced $0 / Paid $7,824 / Owed -$7,824 and contradict itself).
  if (hasQbPaid && !hasLedgerActuals) {
    return (
      <section className="rounded border border-card-border bg-card overflow-hidden">
        <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-card-border">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Payment history
          </h2>
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            Sourced from QuickBooks
          </span>
        </header>
        <div className="p-4">
          <div className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)] font-bold">
            Lifetime paid
          </div>
          <div className="mt-1.5 text-2xl text-white tabular-nums">
            {formatCents(rollup.paidCents)}
          </div>
          <div className="mt-1 text-[11px] text-chrome leading-snug">
            Per QuickBooks
            {rollup.paidSyncedAt
              ? ` · as of ${rollup.paidSyncedAt.slice(0, 10)}`
              : ""}
          </div>
          <p className="mt-3 text-[11px] text-muted leading-relaxed">
            Booking-side projected and committed figures, plus invoiced and
            owed actuals, populate as the booking and QuickBooks invoice syncs
            land.
          </p>
        </div>
      </section>
    );
  }

  const cells = [
    {
      label: "Projected",
      value: rollup.projectedCents,
      foot: "open Bookings, not yet committed",
    },
    {
      label: "Committed",
      value: rollup.committedCents,
      foot: "committed, not yet invoiced",
    },
    {
      label: "Invoiced",
      value: rollup.invoicedCents,
      foot: "invoices issued",
    },
    {
      label: "Paid",
      value: rollup.paidCents,
      foot: "lifetime to date",
    },
    {
      label: "Owed",
      value: rollup.owedCents,
      foot: "invoiced minus paid",
    },
  ];

  return (
    <section className="rounded border border-card-border bg-card overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-card-border">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Payment history
        </h2>
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Sourced from booked costs
        </span>
      </header>
      <div className="grid grid-cols-5 divide-x divide-card-border">
        {cells.map((c) => (
          <div key={c.label} className="p-4">
            <div className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)] font-bold">
              {c.label}
            </div>
            <div className="mt-1.5 text-lg text-white tabular-nums">
              {formatCents(c.value)}
            </div>
            <div className="mt-1 text-[11px] text-chrome leading-snug">
              {c.foot}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
