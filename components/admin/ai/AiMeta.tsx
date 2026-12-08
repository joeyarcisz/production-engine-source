"use client";

import type { ReactNode } from "react";
import type { DealFlag } from "@/lib/project-engine/lifecycle";

/**
 * The one consistent Assistant Producer layer. Four small primitives sharing a
 * palette so AI freshness, integrity flags, the correct/regenerate affordance,
 * and AI-vs-human provenance read as one labeled system across every stage.
 */

function formatWhen(iso: string | null): string {
  if (!iso) return "not yet read";
  try {
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

/** Canonical "Assistant Producer · AI last read this on X" line, with a stale
 *  badge and an optional action slot (where the regenerate button sits). */
export function AiFreshness({
  aiRanAt,
  isStale,
  staleReason,
  action,
  compact = false,
}: {
  aiRanAt: string | null;
  isStale: boolean;
  staleReason?: string | null;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-[10px] uppercase tracking-widest text-muted">
        <span className="text-steel">Assistant Producer</span>
        {compact ? " · " : " · AI last read this on "}
        {aiRanAt ? formatWhen(aiRanAt) : "not yet read"}
      </span>
      {isStale && (
        <span
          title={staleReason ?? undefined}
          className="border border-amber-500/30 bg-steel/10 px-2 py-0.5 text-[9px] uppercase tracking-widest text-amber-200"
        >
          Stale{staleReason ? `: ${staleReason}` : ""}
        </span>
      )}
      {action}
    </div>
  );
}

/** Integrity chip rendering a deriver flag as an "unverified / mismatch"
 *  signal. Warn flags read red; info flags read steel. */
export function FlagPill({ flag }: { flag: DealFlag }) {
  const tone =
    flag.tone === "warn"
      ? "border-red-300/30 bg-steel/10 text-red-200"
      : "border-steel/25 bg-steel/10 text-steel";
  return (
    <span
      title={flag.label}
      className={`border px-2 py-0.5 text-[9px] uppercase tracking-widest ${tone}`}
    >
      Unverified: {flag.label}
    </span>
  );
}

/** The single correct/regenerate button pattern (DoD #5). Every "fix or rebuild
 *  the AI output" control across stages uses this so they read as a family. */
export function AiActionButton({
  onClick,
  idleLabel,
  busyLabel,
  pending = false,
  disabled = false,
  variant = "primary",
  kind = "regenerate",
}: {
  onClick: () => void;
  idleLabel: string;
  busyLabel: string;
  pending?: boolean;
  disabled?: boolean;
  /** Visual weight only. */
  variant?: "primary" | "secondary";
  /** Action type, which drives the glyph independent of visual weight, so the
   *  same verb always wears the same glyph: regenerate/generate = rotate,
   *  correct/edit = pencil, navigation = none. */
  kind?: "regenerate" | "correct" | "nav";
}) {
  const base =
    "inline-flex items-center gap-1.5 px-4 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest transition-colors disabled:opacity-50";
  const skin =
    variant === "primary"
      ? "bg-steel text-black"
      : "border border-card-border text-steel hover:border-steel";
  const glyph = kind === "regenerate" ? "↻" : kind === "correct" ? "✎" : null;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending || disabled}
      className={`${base} ${skin}`}
    >
      {glyph && (
        <span aria-hidden className="text-[11px] leading-none">
          {glyph}
        </span>
      )}
      {pending ? busyLabel : idleLabel}
    </button>
  );
}

/** Section-level provenance: AI-asserted (dashed steel) vs human-confirmed
 *  (solid emerald). Distinguishes what the AI claimed from what a producer
 *  verified (DoD #3). Keep this for the small provenance line inside details;
 *  the headline review status uses ReviewStatusBadge below. */
export function ProvenanceTag({ source }: { source: "ai" | "human" }) {
  return source === "ai" ? (
    <span className="border border-dashed border-steel/50 px-2 py-0.5 text-[9px] uppercase tracking-widest text-steel">
      AI-asserted
    </span>
  ) : (
    <span className="border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[9px] uppercase tracking-widest text-emerald-700">
      Confirmed
    </span>
  );
}

/**
 * The one human-useful review status, shown at the headline of an AI section
 * instead of "AI-asserted". Plain producer language: what needs Joey's
 * judgment next. Deeper AI provenance moves into a details line / disclosure.
 */
export type ReviewStatus =
  | "not_started"
  | "working"
  | "needs_review"
  | "ready"
  | "confirmed"
  | "failed";

const REVIEW_META: Record<ReviewStatus, { label: string; className: string }> = {
  not_started: {
    label: "Not started",
    className: "border-card-border text-muted",
  },
  working: {
    label: "Working",
    className: "border-steel/25 bg-steel/10 text-steel",
  },
  needs_review: {
    label: "Needs review",
    className: "border-amber-400/30 bg-steel/10 text-amber-200",
  },
  ready: {
    label: "Ready",
    className: "border-steel/30 bg-steel/10 text-steel",
  },
  confirmed: {
    label: "Confirmed",
    className: "border-emerald-400/30 bg-emerald-500/10 text-emerald-700",
  },
  failed: {
    label: "Failed",
    className: "border-red-400/30 bg-steel/10 text-red-200",
  },
};

export function ReviewStatusBadge({ status }: { status: ReviewStatus }) {
  const meta = REVIEW_META[status];
  return (
    <span
      className={`border px-2 py-0.5 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
