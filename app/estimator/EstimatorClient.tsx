"use client";

/**
 * Public /estimator: sample estimates.
 *
 * Live estimates run only inside a paid workspace (#1034), so a visitor here
 * reads finished estimator output instead of a form that would refuse them.
 * Each sample is a real brief and the three paths (Minimum, Right, Premium)
 * the public pipeline returned for it; see lib/estimator-samples for how they
 * were made and how to refresh them. Nothing on this page calls a model.
 */

import { useState } from "react";
import { GrowthLink } from "@/components/growth/GrowthLink";
import {
  ESTIMATOR_SAMPLES,
  SAMPLE_PATH_ORDER,
  samplePathTotal,
  type EstimatorSample,
  type SampleLineItem,
  type SamplePathKey,
} from "@/lib/estimator-samples";

const PATH_LABELS: Record<SamplePathKey, string> = {
  minimum: "Minimum",
  right: "Right",
  premium: "Premium",
};

const fmt = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

const humanize = (s: string) =>
  s.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** "2026-12-03" as "December 3, 2026", fixed to UTC so it never shifts a day. */
function runDate(isoDay: string): string {
  return new Date(`${isoDay}T12:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

function rateLabel(li: SampleLineItem): string {
  const basis = li.rateBasis?.trim();
  const suffix = basis ? ` · ${basis}` : "";
  if (li.rateType.startsWith("PERCENT_OF_")) {
    const base = li.rateType.replace("PERCENT_OF_", "").replace(/_/g, " ");
    const resolvedBase =
      li.unitRate > 0
        ? ` (${fmt(Math.round(li.lineTotal / (li.unitRate / 100)))})`
        : "";
    return `${li.unitRate}% of ${base.toUpperCase()}${resolvedBase}${suffix}`;
  }
  const qty = li.quantity ?? 1;
  const days = li.days ?? 1;
  const dimensions = days && days !== 1 ? `${qty} × ${days}d` : `${qty}`;
  return `${fmt(li.unitRate)} / ${li.rateType.toLowerCase()} · ${dimensions}${suffix}`;
}

function groupByCategory(items: SampleLineItem[]): [string, SampleLineItem[]][] {
  const groups = new Map<string, SampleLineItem[]>();
  for (const li of items) {
    const arr = groups.get(li.category) ?? [];
    arr.push(li);
    groups.set(li.category, arr);
  }
  return Array.from(groups.entries());
}

const kickerClass =
  "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

export default function EstimatorClient() {
  const [sampleId, setSampleId] = useState(ESTIMATOR_SAMPLES[0].id);
  const sample =
    ESTIMATOR_SAMPLES.find((s) => s.id === sampleId) ?? ESTIMATOR_SAMPLES[0];
  const [selectedPath, setSelectedPath] = useState<SamplePathKey>(
    sample.estimate.recommendedPath,
  );

  function selectSample(next: EstimatorSample) {
    setSampleId(next.id);
    setSelectedPath(next.estimate.recommendedPath);
  }

  // The page (app/estimator/page.tsx) frames this with the public site's
  // nav, title and footer. The estimate itself wears the workspace's paper
  // treatment, the same one the signed-in estimator renders its result in.
  return (
    <div className="admin-paper" style={{ minHeight: 0, background: "transparent" }}>
      <div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-6 items-start">
        <div className="space-y-4">
          <div className="bg-card border border-card-border rounded p-4">
            <p className={kickerClass} id="estimator-sample-picker">
              Pick a brief
            </p>
            <div
              className="mt-2 space-y-2"
              role="radiogroup"
              aria-labelledby="estimator-sample-picker"
            >
              {ESTIMATOR_SAMPLES.map((s) => {
                const selected = s.id === sample.id;
                const recommended = s.estimate.paths[s.estimate.recommendedPath];
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => selectSample(s)}
                    className={`w-full text-left rounded border p-3 transition-colors ${
                      selected
                        ? "border-steel bg-white/5"
                        : "border-card-border bg-card hover:border-steel/50"
                    }`}
                  >
                    <span className="block text-sm font-bold text-white">{s.label}</span>
                    <span className="mt-0.5 block text-[11px] text-muted">
                      {s.place} · {PATH_LABELS[s.estimate.recommendedPath]} path{" "}
                      <span className="tabular-nums">{fmt(samplePathTotal(recommended))}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-card border border-card-border rounded p-4">
            <p className={kickerClass}>The brief</p>
            <blockquote className="mt-2 border-l-2 border-steel/50 pl-3 text-xs text-white/90 leading-relaxed">
              {sample.brief}
            </blockquote>
            <p className="mt-3 text-[11px] text-muted leading-relaxed">
              The estimator returned the estimate shown here from this brief on{" "}
              {runDate(sample.generatedOn)}. It is shown as it came out, with
              no edits. Rates are market references for {sample.place}, not a
              quote.
            </p>
          </div>

          <div className="bg-card border border-card-border rounded p-4 text-[11px] text-muted leading-relaxed">
            <p className={kickerClass}>Your own briefs</p>
            <p className="mt-2">
              In a Production Engine workspace, the estimator runs on your own
              briefs, and each estimate is saved with its job.
            </p>
            <GrowthLink
              href="/pricing?from=estimator"
              ctaId="estimator_samples_plans"
              eventName="trial_signup_handoff"
              eventProperties={{ cta_position: "estimator_samples" }}
              className="mt-2 inline-block text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              See plans
            </GrowthLink>
          </div>
        </div>

        <SampleEstimate
          sample={sample}
          selectedPath={selectedPath}
          onSelectPath={setSelectedPath}
        />
      </div>
    </div>
  );
}

function SampleEstimate({
  sample,
  selectedPath,
  onSelectPath,
}: {
  sample: EstimatorSample;
  selectedPath: SamplePathKey;
  onSelectPath: (path: SamplePathKey) => void;
}) {
  const estimate = sample.estimate;
  const activePath = estimate.paths[selectedPath];
  const groups = groupByCategory(activePath.lineItems);

  return (
    <div className="bg-card border border-card-border rounded p-4 space-y-4">
      {/* Estimate header */}
      <div className="border-b border-card-border pb-3">
        <h2 className="text-base font-bold uppercase tracking-wide text-white font-[family-name:var(--font-heading)]">
          {estimate.title}
        </h2>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {estimate.projectType && <span>{estimate.projectType}</span>}
          {estimate.market && <span>{estimate.market}</span>}
        </div>
      </div>

      {/* Path picker: the three paths */}
      <div>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Estimate path">
          {SAMPLE_PATH_ORDER.map((key) => {
            const path = estimate.paths[key];
            const selected = key === selectedPath;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onSelectPath(key)}
                className={`text-left rounded border p-2.5 transition-colors ${
                  selected
                    ? "border-steel bg-white/5"
                    : "border-card-border bg-card hover:border-steel/50"
                }`}
              >
                <span className="block text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  {PATH_LABELS[key]}
                </span>
                <span className="mt-0.5 block text-sm font-bold tabular-nums text-white">
                  {fmt(samplePathTotal(path))}
                </span>
                {key === estimate.recommendedPath && (
                  <span className="mt-1 inline-block text-[8px] uppercase tracking-[0.2em] text-steel">
                    Recommended
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-muted leading-relaxed">
          {estimate.recommendationReason}
        </p>
      </div>

      {/* Selected path meta */}
      <div className="border-t border-card-border pt-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          <span>
            {activePath.shootDays} shoot {activePath.shootDays === 1 ? "day" : "days"}
          </span>
          <span>{activePath.crewShape}</span>
          <span>Confidence: {activePath.confidence}</span>
        </div>
        {activePath.summary && (
          <p className="mt-2 text-[11px] text-muted leading-relaxed">
            {activePath.summary}
          </p>
        )}
      </div>

      {/* Line items grouped by category */}
      <div className="space-y-4">
        {groups.map(([category, items]) => {
          const subtotal = items.reduce((s, li) => s + (li.lineTotal || 0), 0);
          return (
            <div key={category}>
              <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-steel/80 font-[family-name:var(--font-heading)] mb-1.5">
                <span>{humanize(category)}</span>
                <span className="tabular-nums">{fmt(subtotal)}</span>
              </div>
              <div className="space-y-1.5">
                {items.map((li, i) => (
                  <div
                    key={i}
                    className="flex items-baseline justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="text-white/90">{li.name}</span>
                      <span className="block text-[10px] text-muted">
                        {rateLabel(li)}
                      </span>
                    </div>
                    <span className="tabular-nums text-white shrink-0">
                      {fmt(li.lineTotal)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Grand total for the selected path */}
      <div className="border-t border-card-border pt-3 flex items-center justify-between">
        <span className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {PATH_LABELS[selectedPath]} Total
        </span>
        <span className="text-lg font-bold tabular-nums text-steel font-[family-name:var(--font-heading)]">
          {fmt(samplePathTotal(activePath))}
        </span>
      </div>

      {/* Path detail: why the numbers + what it leaves out */}
      {(activePath.whyTheseNumbers || activePath.notIncluded.length > 0) && (
        <div className="border-t border-card-border pt-3 space-y-3">
          {activePath.whyTheseNumbers && (
            <div>
              <p className={`${kickerClass} mb-1.5`}>Why these numbers</p>
              <p className="text-[11px] text-muted leading-relaxed">
                {activePath.whyTheseNumbers}
              </p>
            </div>
          )}
          {activePath.notIncluded.length > 0 && (
            <div>
              <p className={`${kickerClass} mb-1.5`}>Not included in this path</p>
              <BulletList items={activePath.notIncluded} />
            </div>
          )}
        </div>
      )}

      <Section title="What moves the price" items={estimate.priceMovers} />
      <Section title="Terms" items={estimate.terms} />
      <Section title="Assumptions" items={estimate.assumptions} />

      {estimate.warnings.length > 0 && (
        <div className="border-t border-card-border pt-3">
          <p className="text-[10px] uppercase tracking-widest text-amber-500/80 font-[family-name:var(--font-heading)] mb-2">
            Warnings
          </p>
          <ul className="space-y-1">
            {estimate.warnings.map((w, i) => (
              <li key={i} className="flex gap-2 text-[11px] text-amber-200/70">
                <span className="shrink-0">▲</span>
                <span>{w}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-[10px] text-muted/60 leading-relaxed border-t border-card-border pt-3">
        AI-generated sample estimate. Line totals are computed from the listed
        items; review every line before using any of it in a bid.
      </p>
    </div>
  );
}

function Section({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="border-t border-card-border pt-3">
      <p className={`${kickerClass} mb-2`}>{title}</p>
      <BulletList items={items} />
    </div>
  );
}

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2 text-[11px] text-muted">
          <span className="text-steel/60 shrink-0">▸</span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}
