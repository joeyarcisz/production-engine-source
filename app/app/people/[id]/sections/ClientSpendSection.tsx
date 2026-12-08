"use client";

/**
 * Three-signal client spend intelligence panel. DERIVED, INFERRED,
 * STATED, never collapsed into a single figure.
 *
 * Spec: docs/architecture/people/client-spend-intelligence.md.
 */
import { useState } from "react";

import { formatCents } from "@/lib/people/format";
import CollapsedSectionStrip from "./CollapsedSectionStrip";

interface ClientSpend {
  /** Lifetime paid from QuickBooks. Null = never synced (shown as "not synced"). */
  historicalPaidCents: number | null;
  historicalPaidSyncedAt: string | null;
  historicalProjectCount: number;
  typicalMinCents: number | null;
  typicalMaxCents: number | null;
  typicalSampleSize: number;
  statedProjectionCents: number | null;
  statedProjectionLabel: string | null;
}

// Deterministic YYYY-MM-DD slice of an ISO string. Avoids SSR/CSR locale and
// timezone hydration drift that toLocaleDateString() would introduce.
function formatSyncedAt(iso: string): string {
  return iso.slice(0, 10);
}

export default function ClientSpendSection({ spend }: { spend: ClientSpend }) {
  const [open, setOpen] = useState(false);
  const contentId = "client-spend-intelligence-panel";
  const hasPaid =
    spend.historicalPaidCents != null && spend.historicalPaidCents > 0;
  const noSignals =
    !hasPaid &&
    spend.historicalProjectCount === 0 &&
    spend.typicalSampleSize === 0 &&
    spend.statedProjectionCents == null;
  if (noSignals) {
    return (
      <CollapsedSectionStrip title="Client spend" emptyIndicator="no figures yet">
        <p>
          No spend figures yet. Three independent figures (Calculated,
          Estimated, Entered) populate as paid projects accumulate or as
          a producer captures a client-stated projection on the
          Opportunity surface.
        </p>
        <p className="mt-2">
          The figures are never collapsed into one number. They are
          inputs the producer synthesizes.
        </p>
      </CollapsedSectionStrip>
    );
  }

  return (
    <section className="rounded border border-card-border bg-card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={contentId}
        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02] focus:outline-none focus:ring-1 focus:ring-steel/40"
      >
        <span className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Client spend
        </span>
        <span className="flex items-center gap-3">
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            {open ? "Collapse" : "Expand"}
          </span>
          <Chevron open={open} />
        </span>
      </button>

      {open ? (
        <div
          id={contentId}
          className="grid grid-cols-3 divide-x divide-card-border border-t border-card-border"
        >
          <div className="p-5">
            <SignalHeader label="Calculated" sub="Historical" variant="solid" />
            <div className="mt-3 text-2xl tabular-nums">
              {spend.historicalPaidCents == null ? (
                <span className="text-muted">not synced</span>
              ) : (
                <span className="text-white">
                  {formatCents(spend.historicalPaidCents)}
                </span>
              )}
            </div>
            <p className="mt-2.5 text-[11px] text-chrome leading-relaxed">
              {spend.historicalPaidCents == null
                ? "QuickBooks not synced yet."
                : `Lifetime paid, per QuickBooks${
                    spend.historicalPaidSyncedAt
                      ? ` · as of ${formatSyncedAt(spend.historicalPaidSyncedAt)}`
                      : ""
                  }.`}
            </p>
          </div>

          <div className="p-5">
            <SignalHeader label="Estimated" sub="Typical project" variant="dashed" />
            <div className="mt-3 text-2xl text-chrome tabular-nums">
              {spend.typicalSampleSize > 0 &&
              spend.typicalMinCents != null &&
              spend.typicalMaxCents != null
                ? `${formatCents(spend.typicalMinCents)} - ${formatCents(spend.typicalMaxCents)}`
                : "no pattern yet"}
            </div>
            {spend.typicalSampleSize > 0 ? (
              <p className="mt-2.5 text-[11px] text-chrome leading-relaxed">
                {`Typical range across ${spend.typicalSampleSize} paid projects.`}
              </p>
            ) : null}
          </div>

          <div className="p-5">
            <SignalHeader label="Entered" sub="Projected" variant="solid-accent" />
            <div className="mt-3 text-2xl text-white tabular-nums">
              {spend.statedProjectionCents != null
                ? formatCents(spend.statedProjectionCents)
                : "not stated"}
            </div>
            {spend.statedProjectionLabel ? (
              <p className="mt-2.5 text-[11px] text-chrome leading-relaxed">
                {spend.statedProjectionLabel}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      className={`w-3 h-3 text-muted transition-transform duration-150 ${
        open ? "rotate-90" : ""
      }`}
      aria-hidden="true"
    >
      <path d="M7 5l6 5-6 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SignalHeader({
  label,
  sub,
  variant,
}: {
  label: string;
  sub: string;
  variant: "solid" | "dashed" | "solid-accent";
}) {
  const tagClass =
    variant === "solid"
      ? "border-steel/80 text-white"
      : variant === "dashed"
        ? "border-dashed border-chrome text-chrome"
        : "border-steel/80 text-white bg-steel/10";
  return (
    <div className="flex items-center gap-2">
      <span
        className={`text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border rounded-sm font-[family-name:var(--font-heading)] ${tagClass}`}
      >
        {label}
      </span>
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {sub}
      </span>
    </div>
  );
}
