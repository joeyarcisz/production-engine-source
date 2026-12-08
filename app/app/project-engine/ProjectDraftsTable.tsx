"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CHIP_LABELS,
  type ChipKey,
  type DealFlag,
  type LifecycleStage,
} from "@/lib/project-engine/lifecycle";
import { formatCents } from "@/lib/money";
import { EmptyState } from "@/components/app/EmptyState";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

export interface DraftRow {
  briefId: string;
  title: string;
  clientLabel: string | null;
  stage: LifecycleStage;
  stageLabel: string;
  headlineTotalCents: number | null;
  headlineIsExpired: boolean;
  headlineIsDeclined: boolean;
  headlineEstimateNumber: string | null;
  pathsFilled: number;
  pathsTotal: number;
  flags: DealFlag[];
  updatedLabel: string;
  href: string;
  productionHref: string | null;
  productionPhaseLabel: string | null;
  productionStateLabel: string | null;
  nextMove: string;
  isPromoted: boolean;
  isTerminal: boolean;
}

const CHIP_ORDER: ChipKey[] = ["all", "active", "promoted", "lost_expired"];

function money(cents: number | null) {
  if (cents == null) return "Not priced";
  return formatCents(cents);
}

// This table renders only inside the tan .admin-paper surface. That surface
// collapses amber/red/green/rose backgrounds AND text to one solid color, so an
// accent-on-accent chip (e.g. text-amber on bg-amber) reads as a blank bar. The
// safe paper pattern is a neutral pale background with the accent carried by the
// border and text. emerald is not remapped, so it keeps a pale tinted fill.
function stageTone(stage: LifecycleStage) {
  switch (stage) {
    case "promoted":
    case "awarded":
      return "border-emerald-600/30 bg-emerald-500/10 text-emerald-800";
    case "proposed":
    case "priced":
      return "border-card-border bg-steel/5 text-steel";
    case "shaping":
    case "intake":
      return "border-amber-600/40 bg-steel/5 text-amber-700";
    case "lost_expired":
      return "border-red-600/40 bg-steel/5 text-red-700";
  }
}

function flagTone(tone: DealFlag["tone"]) {
  return tone === "warn"
    ? "border-red-600/40 bg-steel/5 text-red-700"
    : "border-card-border bg-steel/5 text-steel";
}

function matchesChip(row: DraftRow, chip: ChipKey) {
  if (chip === "all") return true;
  if (chip === "promoted") return row.isPromoted;
  if (chip === "lost_expired") return row.isTerminal;
  return !row.isPromoted && !row.isTerminal; // active (pre-promotion)
}

export default function ProjectDraftsTable({
  rows,
  chipCounts,
}: {
  rows: DraftRow[];
  chipCounts: Record<ChipKey, number>;
}) {
  const [chip, setChip] = useState<ChipKey>("all");
  const visible = rows.filter((row) => matchesChip(row, chip));

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-1">
          {CHIP_ORDER.map((key) => {
            const active = key === chip;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setChip(key)}
                className={`flex items-center gap-2 border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest transition-colors ${
                  active
                    ? "border-steel bg-steel/10 text-steel"
                    : "border-card-border text-muted hover:text-chrome"
                }`}
              >
                <span>{CHIP_LABELS[key]}</span>
                <span className={active ? "text-steel" : "text-muted/70"}>
                  {chipCounts[key]}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[10px] uppercase tracking-widest text-muted">
          {visible.length} of {rows.length} record{rows.length === 1 ? "" : "s"}
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="border border-card-border bg-card p-6">
          <EmptyState
            title="No deals in the pipeline."
            detail="Every deal starts as a brief. Use Add a bid above to file the job, get a fast number, or price the brief the client sent. Each one becomes a brief you can scope, price, and turn into a project. Deals stay on this list until they are won or dropped."
            action={{ label: "New job", href: "/app/project-engine/new" }}
          />
        </div>
      ) : visible.length === 0 ? (
        <div className="border border-card-border bg-card p-6">
          <p className="text-sm text-muted">No deals in this filter.</p>
        </div>
      ) : (
        <div className="divide-y divide-card-border border border-card-border bg-card">
          {visible.map((row) => (
            <div
              key={row.briefId}
              className="group grid gap-4 px-5 py-4 transition-colors hover:bg-white/[0.025] lg:grid-cols-[1fr_180px_110px]"
            >
              {/* Primary: links to the deal's canonical home (the brief). */}
              <Link href={row.href} className="block">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="text-base text-white group-hover:text-steel">
                    {row.title}
                    <ExampleRecordTag recordId={row.briefId} />
                  </h3>
                  <span
                    className={`border px-2 py-0.5 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest ${stageTone(row.stage)}`}
                  >
                    {row.stageLabel}
                  </span>
                </div>
                {row.clientLabel && (
                  <p className="mt-1 text-xs text-muted">{row.clientLabel}</p>
                )}
                {row.flags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {row.flags.map((f) => (
                      <span
                        key={f.code}
                        title={f.label}
                        className={`border px-2 py-0.5 text-[9px] uppercase tracking-widest ${flagTone(f.tone)}`}
                      >
                        {f.label}
                      </span>
                    ))}
                  </div>
                )}
                <p className="mt-2 max-w-3xl text-xs leading-relaxed text-chrome/80">
                  {row.nextMove}
                </p>
              </Link>

              {/* Headline ceiling, sourced from the active estimate. */}
              <div>
                <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted">
                  Bid total
                </p>
                <p
                  className={`mt-1 text-sm ${row.headlineIsExpired ? "text-red-700 line-through" : "text-steel"}`}
                >
                  {money(row.headlineTotalCents)}
                </p>
                {row.headlineIsExpired && (
                  <p className="text-[9px] uppercase tracking-widest text-red-700">
                    Expired
                  </p>
                )}
                {row.headlineIsDeclined && (
                  <p className="text-[9px] uppercase tracking-widest text-red-700">
                    Declined
                  </p>
                )}
                {row.headlineEstimateNumber && (
                  <p className="mt-0.5 text-[10px] text-muted">
                    {row.headlineEstimateNumber}
                  </p>
                )}
                {row.isPromoted && (
                  <div className="mt-2">
                    {row.productionHref ? (
                      <Link
                        href={row.productionHref}
                        className="inline-block font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-emerald-700 underline-offset-2 hover:underline"
                      >
                        Open project
                      </Link>
                    ) : (
                      // Soft-deleted project: the production route 404s, so we
                      // send the producer to the deal to repair the link
                      // instead of rendering an unsafe Open button.
                      <Link
                        href={row.href}
                        className="inline-block font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-amber-700 underline-offset-2 hover:underline"
                      >
                        Repair project link
                      </Link>
                    )}
                    {(row.productionPhaseLabel || row.productionStateLabel) && (
                      <p className="mt-0.5 text-[10px] text-muted">
                        {row.productionPhaseLabel
                          ? `Phase: ${row.productionPhaseLabel}`
                          : ""}
                        {row.productionStateLabel
                          ? `${row.productionPhaseLabel ? " · " : ""}${row.productionStateLabel} on production side`
                          : ""}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div>
                <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted">
                  Updated
                </p>
                <p className="mt-1 text-sm text-steel">{row.updatedLabel}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
