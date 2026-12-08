/**
 * Compact summary of an AI-parsed brief.
 *
 * Renders above the ProjectEngineWorkspace on the brief detail page
 * when Brief.parsedBrief is non-null. Surfaces the most actionable
 * sections of the parser output: unknowns, risks, recommended next
 * steps, and shows what the parser auto-filled so the producer can
 * spot-check.
 *
 * Producer-facing copy: "AI parsed this brief on [date]". The full
 * structured output is available via the API endpoint; this component
 * only displays the lists most useful in the moment.
 */
import type { ParsedBrief } from "@/lib/parse-brief";
import { AiFreshness, ReviewStatusBadge } from "@/components/admin/ai/AiMeta";
import type { AiSectionMeta } from "@/lib/project-engine/ai-meta";

interface ParsedBriefSummaryProps {
  parsed: ParsedBrief;
  parsedAt: string | null;
  briefId: string;
  intakeCompletenessScore?: number | null;
  meta?: AiSectionMeta;
}

function formatDate(iso: string | null): string {
  if (!iso) return "";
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

export default function ParsedBriefSummary({
  parsed,
  parsedAt,
  briefId,
  intakeCompletenessScore,
  meta,
}: ParsedBriefSummaryProps) {
  const hasUnknowns = parsed.unknowns.length > 0;
  const hasRisks = parsed.risks.length > 0;
  const hasNextSteps = parsed.recommended_next_steps.length > 0;
  const hasDeliverables = parsed.deliverables.length > 0;
  const hasLocations = parsed.locations.length > 0;

  // Bail early if the parse output is essentially empty.
  if (
    !hasUnknowns &&
    !hasRisks &&
    !hasNextSteps &&
    !hasDeliverables &&
    !hasLocations &&
    !parsed.budget_clues
  ) {
    return null;
  }

  const projectDna = buildProjectDna(parsed);
  const primaryRisk = parsed.risks[0] ?? "No major production threat surfaced yet.";
  const primaryMove =
    parsed.recommended_next_steps[0] ??
    parsed.unknowns[0] ??
    "Shape the brief breakdown before pricing.";

  const signalCount =
    parsed.unknowns.length + parsed.risks.length + parsed.recommended_next_steps.length;

  return (
    <section className="border border-card-border bg-card">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-white/[0.03]">
          <span>
            <span className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-widest text-steel">
                Assistant Producer read
              </span>
              <ReviewStatusBadge status="needs_review" />
            </span>
            <span className="mt-1 block max-w-5xl truncate text-xs text-muted">
              {projectDna}
            </span>
          </span>
          <span className="shrink-0 text-[10px] uppercase tracking-widest text-muted">
            {signalCount} notes
          </span>
        </summary>
        <div className="grid gap-4 border-t border-card-border p-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              {meta ? (
                <AiFreshness
                  aiRanAt={meta.aiRanAt}
                  isStale={meta.isStale}
                  staleReason={meta.staleReason}
                  compact
                />
              ) : (
                <span className="text-[10px] text-muted">{formatDate(parsedAt)}</span>
              )}
              {typeof intakeCompletenessScore === "number" && (
                <span className="text-[10px] uppercase tracking-widest text-muted">
                  Brief{" "}
                  <span
                    className={
                      intakeCompletenessScore >= 75
                        ? "text-emerald-700"
                        : intakeCompletenessScore >= 50
                          ? "text-amber-300"
                          : "text-red-300"
                    }
                  >
                    {intakeCompletenessScore}%
                  </span>
                </span>
              )}
            </div>
            <p className="mt-3 max-w-4xl text-sm leading-relaxed text-chrome">
              {projectDna}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <div>
              <p className="text-[9px] uppercase tracking-widest text-muted">
                Watch first
              </p>
              <p className="mt-1 text-sm text-chrome">{primaryRisk}</p>
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-widest text-muted">
                Next producer move
              </p>
              <p className="mt-1 text-sm text-chrome">{primaryMove}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-card-border p-4 lg:grid-cols-3">
          <Column
            title="Open questions"
            tone="amber"
            empty="No open questions flagged."
            items={parsed.unknowns}
          />
          <Column
            title="Risks to flag"
            tone="red"
            empty="No risks flagged."
            items={parsed.risks}
          />
          <Column
            title="Recommended next steps"
            tone="emerald"
            empty="No next steps yet."
            items={parsed.recommended_next_steps}
          />
        </div>

        {(hasDeliverables || hasLocations || parsed.budget_clues) && (
          <div className="grid grid-cols-1 gap-4 px-4 pb-4 text-xs sm:grid-cols-3">
            {hasDeliverables && (
              <div>
                <div className="mb-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                  Deliverables ({parsed.deliverables.length})
                </div>
                <ul className="space-y-1 text-chrome">
                  {parsed.deliverables.slice(0, 5).map((d, i) => (
                    <li key={i}>
                      {d.format}
                      {d.count ? ` x ${d.count}` : ""}
                      {d.notes ? <span className="text-muted">: {d.notes}</span> : null}
                    </li>
                  ))}
                  {parsed.deliverables.length > 5 && (
                    <li className="text-muted">
                      + {parsed.deliverables.length - 5} more
                    </li>
                  )}
                </ul>
              </div>
            )}
            {hasLocations && (
              <div>
                <div className="mb-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                  Locations ({parsed.locations.length})
                </div>
                <ul className="space-y-1 text-chrome">
                  {parsed.locations.slice(0, 5).map((loc, i) => (
                    <li key={i}>{loc}</li>
                  ))}
                  {parsed.locations.length > 5 && (
                    <li className="text-muted">
                      + {parsed.locations.length - 5} more
                    </li>
                  )}
                </ul>
              </div>
            )}
            {parsed.budget_clues && (
              <div>
                <div className="mb-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                  Budget clues
                </div>
                <p className="text-chrome italic">&ldquo;{parsed.budget_clues}&rdquo;</p>
              </div>
            )}
          </div>
        )}
        <div className="border-t border-card-border px-4 py-3">
          <a
            href={`/app/project-engine/briefs/${briefId}/intake-review`}
            className="text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white"
          >
            Review brief
          </a>
        </div>
      </details>
    </section>
  );
}

function buildProjectDna(parsed: ParsedBrief) {
  const type = parsed.project_type
    ? parsed.project_type.replace(/_/g, " ")
    : "production inquiry";
  const locationPrefix = parsed.locations.length > 1 ? "Multi-location " : "";
  const deliverableCount = parsed.deliverables.length;
  const riskCount = parsed.risks.length;

  const first = `${locationPrefix}${type}`;
  const deliverablePart =
    deliverableCount > 0
      ? `${deliverableCount} deliverable${deliverableCount === 1 ? "" : "s"}`
      : "deliverables unconfirmed";
  const riskPart =
    riskCount > 0
      ? `${riskCount} risk${riskCount === 1 ? "" : "s"}`
      : "no risks surfaced yet";

  return `${first.charAt(0).toUpperCase()}${first.slice(1)}, ${deliverablePart}, ${riskPart}.`;
}

function Column({
  title,
  tone,
  empty,
  items,
}: {
  title: string;
  tone: "amber" | "red" | "emerald";
  empty: string;
  items: string[];
}) {
  const dotColor =
    tone === "red"
      ? "bg-red-400"
      : tone === "emerald"
        ? "bg-emerald-700"
        : "bg-amber-400";
  return (
    <div>
      <div className="text-[10px] uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]">
        {title}
        {items.length > 0 && (
          <span className="ml-2 text-chrome">{items.length}</span>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-[11px] text-muted/70 italic">{empty}</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item, i) => (
            <li key={i} className="flex items-start gap-2 text-xs text-chrome">
              <span
                className={`mt-1.5 inline-block w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`}
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
