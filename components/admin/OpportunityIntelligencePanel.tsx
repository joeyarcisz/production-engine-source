"use client";

import type { OpportunityStrategy } from "@/lib/opportunity-ai";
import type { OpportunityIntelligence, OpportunitySignalTone } from "@/lib/opportunity-intelligence";

export interface PanelStrategy {
  runId: string;
  strategy: OpportunityStrategy;
  createdAt: string;
  producerAction: string | null;
}

interface Props {
  baseline: OpportunityIntelligence;
  strategy: PanelStrategy | null;
  suggesting: boolean;
  error: string | null;
  onSuggestNextMove: () => void;
  onRate: (action: "accepted" | "rejected") => void;
  onDraftFollowUp: () => void;
}

// NO-DASHBOARD-THEATER: the previous body rendered "DNA" chips + a
// "Risk: …" badge fed by 424 lines of regex heuristic in
// lib/opportunity-intelligence.ts. The chips looked like AI insight but
// were keyword matches on opportunity text, defaulting to "Clean enough
// to shape" / generic DNA tags. Per Rules 3 + 7 (zero-value tiles
// render only when zero is operationally meaningful; explanatory
// documentation does not belong in UI), the body is stripped. That still
// holds: nothing below renders the deterministic baseline. What renders is
// a strategy the producer asked for and a model actually wrote, and only
// once one exists. `baseline` remains in the prop signature so the
// upstream data path keeps flowing (the strategy prompt reads it server
// side, and drafting personalization will want it).

const SIGNAL_TEXT: Record<OpportunitySignalTone, string> = {
  strong: "text-green-300",
  steady: "text-steel",
  watch: "text-amber-200",
  weak: "text-red-300",
};

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function OpportunityIntelligencePanel({
  baseline,
  strategy,
  suggesting,
  error,
  onSuggestNextMove,
  onRate,
  onDraftFollowUp,
}: Props) {
  void baseline;
  const rated = strategy?.producerAction;

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header flex items-center justify-between gap-3">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Deal
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSuggestNextMove}
            disabled={suggesting}
            className="border border-steel/40 text-steel px-4 py-2 text-xs uppercase tracking-widest font-semibold hover:border-steel hover:text-white transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            {suggesting ? "Reading..." : "Suggest Next Step"}
          </button>
          <button
            type="button"
            onClick={onDraftFollowUp}
            className="bg-steel text-black px-4 py-2 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors font-[family-name:var(--font-heading)]"
          >
            Draft Follow-Up
          </button>
        </div>
      </div>

      {(strategy || error) && (
        <div className="dashboard-card-body">
          {error && (
            <p className="text-rose-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {error}
            </p>
          )}

          {strategy && (
            <div className={error ? "mt-4" : undefined}>
              <div className="flex items-baseline justify-between gap-3">
                <p
                  className={`text-sm font-medium ${SIGNAL_TEXT[strategy.strategy.tone]}`}
                >
                  {strategy.strategy.headline}
                </p>
                <span className="text-[10px] uppercase tracking-widest text-muted whitespace-nowrap font-[family-name:var(--font-heading)]">
                  {formatWhen(strategy.createdAt)}
                </span>
              </div>

              <p className="text-sm text-steel mt-3 leading-relaxed">
                {strategy.strategy.narrative}
              </p>

              <p className="text-xs uppercase tracking-widest text-muted mt-5 font-[family-name:var(--font-heading)]">
                Next move
              </p>
              <p className="text-sm text-white mt-1 leading-relaxed">
                {strategy.strategy.recommendedMove}
              </p>

              {strategy.strategy.openQuestions.length > 0 && (
                <>
                  <p className="text-xs uppercase tracking-widest text-muted mt-5 font-[family-name:var(--font-heading)]">
                    Open questions
                  </p>
                  <ul className="mt-1 space-y-1">
                    {strategy.strategy.openQuestions.map((question) => (
                      <li key={question} className="text-sm text-steel leading-relaxed">
                        {question}
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {/*
                The rating is not decoration. lib/opportunity-feedback.ts reads
                it back into the next run's prompt, so a rejected suggestion is
                one the assistant is told not to repeat. Without this control
                nothing ever writes producerAction and that loop stays open.
              */}
              <div className="flex items-center gap-3 mt-5 pt-4 border-t border-white/5">
                {rated ? (
                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Marked {rated}
                  </span>
                ) : (
                  <>
                    <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                      Was this useful
                    </span>
                    <button
                      type="button"
                      onClick={() => onRate("accepted")}
                      className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => onRate("rejected")}
                      className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                    >
                      No
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
