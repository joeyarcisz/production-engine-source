"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { normalizeThreePathEstimateMoney } from "@/lib/estimate-money";
import { hasFailedToolPart, isToolPartSuccess } from "@/lib/ai-tool-part-state";
import { isCreditsExhaustedMessage } from "@/lib/ai-stream-error";
import EstimatePreviewWindow from "@/components/EstimatePreviewWindow";
import { readEstimatorProgress, ESTIMATOR_STAGE_LABELS } from "@/lib/estimator-progress";
import type { EstimatePriceChecks } from "@/lib/estimate-price-check";

type Mode = "quick" | "guided";

interface EstimateLineItemData {
  name: string;
  category: string;
  department: string;
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
  notes: string | null;
  baseRate?: number;
  markupPercent?: number;
  isOwnerLabor?: boolean;
}

type EstimatePathKey = "minimum" | "right" | "premium";

interface EstimatePathData {
  summary: string;
  shootDays: number;
  crewShape: string;
  lineItems: EstimateLineItemData[];
  notIncluded: string[];
  whyTheseNumbers: string;
  confidence: "high" | "medium" | "low";
}

interface GenerateEstimateInput {
  title: string;
  projectType: string;
  market: string;
  paths: Record<EstimatePathKey, EstimatePathData>;
  recommendedPath: EstimatePathKey;
  recommendationReason: string;
  priceMovers: string[];
  warnings: string[];
  assumptions: string[];
  terms: string[];
  priceChecks?: EstimatePriceChecks;
}

const ESTIMATE_PATH_KEYS: EstimatePathKey[] = ["minimum", "right", "premium"];

interface AskQuestionInput {
  text: string;
  options?: string[];
  context: string;
  impact: string;
}

// Recompute lineTotal using the same logic as the server (lib/estimate-utils.ts)
// to prevent display/save mismatches
function recomputeLineTotal(unitRate: number, quantity: number, days: number, rateType: string): number {
  if (rateType.startsWith("PERCENT_OF_")) return 0;
  if (rateType === "PER_MILE") {
    return Math.round((unitRate / 100) * quantity * days);
  }
  return Math.round(unitRate * quantity * days);
}

const PAYROLL_BASE_CATEGORIES = new Set([
  "ABOVE_THE_LINE",
  "PRE_PRO",
  "CREW",
  "TALENT",
  "ART_DEPARTMENT",
  "SAFETY",
]);

const BTL_EXCLUDED_CATEGORIES = new Set([
  "ABOVE_THE_LINE",
  "PRODUCTION_FEE",
  "INSURANCE",
  "PAYROLL",
]);

type PreviewLineItem = EstimateLineItemData;

function previewCostTotal(line: PreviewLineItem): number {
  if (line.baseRate == null) return line.lineTotal;
  if (line.rateType === "PER_MILE") {
    return Math.round((line.baseRate / 100) * line.quantity * (line.days ?? 1));
  }
  return Math.round(line.baseRate * line.quantity * (line.days ?? 1));
}

function previewPercentReferenceTotal(rateType: string, items: PreviewLineItem[]): number {
  const nonPercentItems = items.filter((li) => !li.rateType.startsWith("PERCENT_OF_"));
  if (rateType === "PERCENT_OF_PAYROLL") {
    return nonPercentItems
      .filter((li) => !li.isOwnerLabor)
      .filter((li) => PAYROLL_BASE_CATEGORIES.has(li.category))
      .reduce((sum, li) => sum + previewCostTotal(li), 0);
  }
  if (rateType === "PERCENT_OF_BTL") {
    return nonPercentItems
      .filter((li) => !BTL_EXCLUDED_CATEGORIES.has(li.category))
      .reduce((sum, li) => sum + previewCostTotal(li), 0);
  }
  if (rateType === "PERCENT_OF_LINE") return 0;
  return nonPercentItems.reduce((sum, li) => sum + li.lineTotal, 0);
}

function recomputePreviewLineTotals(items: PreviewLineItem[]): PreviewLineItem[] {
  const withNonPercentTotals = items.map((li) => ({
    ...li,
    lineTotal: recomputeLineTotal(li.unitRate, li.quantity, li.days ?? 1, li.rateType),
  }));

  return withNonPercentTotals.map((li) => {
    if (!li.rateType.startsWith("PERCENT_OF_")) return li;
    const referenceTotal = previewPercentReferenceTotal(li.rateType, withNonPercentTotals);
    return {
      ...li,
      lineTotal: Math.round(referenceTotal * (li.unitRate / 100)),
    };
  });
}

interface AIEstimatePanelProps {
  onEstimateGenerated: (data: GenerateEstimateInput | null) => void;
  onStreamingChange?: (streaming: boolean) => void;
  /** API endpoint to stream from. Defaults to the public demo route. */
  api?: string;
  /**
   * Drops the "Describe your project" heading and the mode hint line. The app
   * estimator's own title already says both, so there they were a second and
   * third telling of the same instruction.
   */
  compact?: boolean;
  /**
   * Text to open the description box with, such as a job the producer already
   * described on Getting Started. Only the starting value: the box stays the
   * producer's to edit, and nothing generates until they press the button.
   */
  initialDescription?: string;
}

export default function AIEstimatePanel({
  onEstimateGenerated,
  onStreamingChange,
  api = "/api/estimates/ai",
  compact = false,
  initialDescription = "",
}: AIEstimatePanelProps) {
  const [mode, setMode] = useState<Mode>("quick");
  const [description, setDescription] = useState(initialDescription);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Track whether we've already fired onEstimateGenerated to avoid duplicates.
  const firedEstimateRef = useRef(false);

  // Recreate transport when mode changes so the correct mode is sent to the API.
  // Mode only changes before the first message, so this is safe and cheap.
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api,
        body: { mode },
      }),
    [mode, api]
  );

  const { messages, sendMessage, status, setMessages, error } = useChat({ transport });

  const isStreaming = status === "streaming" || status === "submitted";

  const progress = useMemo(() => readEstimatorProgress(messages), [messages]);

  // Notify parent of streaming state so EstimateBuilder can disable save
  useEffect(() => {
    onStreamingChange?.(isStreaming);
  }, [isStreaming, onStreamingChange]);

  // Derive tool call state from messages.
  // Static tools produce parts with type "tool-<NAME>" (not "dynamic-tool").
  // Both static and dynamic parts share the same state machine and .input shape.
  const { estimateGenerated, emptyEstimate, pendingQuestion } = useMemo(() => {
    let estimate: GenerateEstimateInput | null = null;
    let question: AskQuestionInput | null = null;

    for (const msg of messages) {
      if (msg.role !== "assistant") continue;
      for (const part of msg.parts) {
        if (part.type === "tool-generate_estimate" && isToolPartSuccess(part)) {
          estimate = part.input as GenerateEstimateInput;
          // A newer estimate answers any earlier question.
          question = null;
        }
        if (part.type === "tool-ask_question" && isToolPartSuccess(part)) {
          question = part.input as AskQuestionInput;
        }
      }
    }

    return {
      estimateGenerated: estimate !== null,
      emptyEstimate:
        estimate !== null &&
        ESTIMATE_PATH_KEYS.every(
          (key) => (estimate?.paths?.[key]?.lineItems?.length ?? 0) === 0,
        ),
      pendingQuestion: question,
    };
  }, [messages]);

  // The model built an estimate and the SDK rejected it (input-error, then
  // output-error). Distinct from "the model asked for more detail": the
  // producer's brief was fine and retrying is the right move.
  const estimateToolFailed = useMemo(
    () => hasFailedToolPart(messages, ["tool-generate_estimate"]),
    [messages],
  );

  // Derived: stream completed but no estimate was produced
  const streamDoneNoResult =
    messages.length > 0 &&
    !isStreaming &&
    !estimateGenerated &&
    !pendingQuestion &&
    !estimateToolFailed &&
    status === "ready";

  // Fire the callback once when a generate_estimate tool call becomes available.
  useEffect(() => {
    if (firedEstimateRef.current) return;

    for (const msg of messages) {
      if (msg.role !== "assistant") continue;
      for (const part of msg.parts) {
        if (part.type === "tool-generate_estimate" && isToolPartSuccess(part)) {
          firedEstimateRef.current = true;
          const raw = part.input as Record<string, unknown>;

          // Defensive validation: ensure critical fields exist before processing.
          // If the model returns malformed data, show the amber "no estimate" banner
          // instead of crashing.
          const rawPaths = raw?.paths as
            | Record<string, { lineItems?: unknown }>
            | undefined;
          if (
            !raw ||
            typeof raw.title !== "string" ||
            !rawPaths ||
            !ESTIMATE_PATH_KEYS.every((key) => Array.isArray(rawPaths[key]?.lineItems))
          ) {
            onEstimateGenerated(null);
            return;
          }

          const data = raw as unknown as GenerateEstimateInput;

          // Sanity check: detect if AI returned rates in cents instead of
          // dollars. Keyed on the MINIMUM path: a lean path over $2M on this
          // surface is almost certainly 100x inflated, while a legitimately
          // large Premium path alone is not proof. Correction applies to all
          // paths together so they stay comparable.
          const pathRawTotal = (items: EstimateLineItemData[]) =>
            items.reduce((sum, li) => {
              if (!li || typeof li.unitRate !== "number") return sum;
              if (li.rateType === "PER_MILE") return sum + Math.round((li.unitRate / 100) * li.quantity * li.days);
              return sum + Math.round(li.unitRate * li.quantity * li.days);
            }, 0);
          const allItems = ESTIMATE_PATH_KEYS.flatMap((key) => data.paths[key].lineItems);
          const needsCorrection =
            pathRawTotal(data.paths.minimum.lineItems) > 2_000_000 &&
            allItems.every((li) => li.rateType !== "PER_MILE" || li.unitRate < 200);

          // Recompute lineTotals to match server-side logic closely before
          // save; the server still recomputes as final authority.
          const fixItems = (items: EstimateLineItemData[]) =>
            recomputePreviewLineTotals(
              items
                .filter((li) => li && typeof li.unitRate === "number" && typeof li.quantity === "number")
                .map((li) => {
                  let unitRate = li.unitRate;
                  let baseRate = li.baseRate;
                  if (needsCorrection && li.rateType !== "PER_MILE") {
                    unitRate = Math.round(li.unitRate / 100);
                    if (baseRate != null) baseRate = Math.round(baseRate / 100);
                  }
                  return {
                    ...li,
                    unitRate,
                    baseRate,
                    lineTotal: recomputeLineTotal(unitRate, li.quantity, li.days ?? 1, li.rateType),
                  };
                }),
            );
          onEstimateGenerated(normalizeThreePathEstimateMoney({
            ...data,
            paths: {
              minimum: { ...data.paths.minimum, lineItems: fixItems(data.paths.minimum.lineItems) },
              right: { ...data.paths.right, lineItems: fixItems(data.paths.right.lineItems) },
              premium: { ...data.paths.premium, lineItems: fixItems(data.paths.premium.lineItems) },
            },
          }));
          return;
        }
      }
    }
  }, [messages, onEstimateGenerated]);

  // Scroll to bottom when messages update
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function handleGenerate() {
    if (!description.trim() || isStreaming) return;
    lastDescriptionRef.current = description.trim();
    sendMessage({ text: description.trim() }, { body: { mode } });
  }

  function handleOptionClick(option: string) {
    sendMessage({ text: option }, { body: { mode } });
  }

  // Keep track of the original description so we can retry without losing it
  const lastDescriptionRef = useRef("");

  function handleRetry() {
    const desc = lastDescriptionRef.current;
    setMessages([]);
    firedEstimateRef.current = false;
    onEstimateGenerated(null);
    // Re-submit the same description after clearing
    if (desc) {
      setDescription(desc);
      setTimeout(() => {
        sendMessage({ text: desc }, { body: { mode } });
      }, 0);
    }
  }

  function handleStartOver() {
    setMessages([]);
    setDescription("");
    firedEstimateRef.current = false;
    onEstimateGenerated(null);
  }

  const hasMessages = messages.length > 0;
  // An outcome box below carries its own Start Over, so a compact panel drops
  // the header one rather than show the same button twice.
  const outcomeShown =
    !isStreaming &&
    (Boolean(error) ||
      estimateToolFailed ||
      streamDoneNoResult ||
      (estimateGenerated && !emptyEstimate));

  return (
    <div className="bg-card border border-card-border rounded p-4 space-y-4">
      {/* Header */}
      {compact && !hasMessages ? null : (
      <div className="flex items-center justify-between">
        {compact ? <span /> : (
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Describe Your Project
          </h2>
        )}
        {hasMessages && !(compact && outcomeShown) && (
          <button
            onClick={handleStartOver}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors"
          >
            Start Over
          </button>
        )}
      </div>
      )}

      {/* Mode toggle: disabled once conversation starts to prevent breaking guided flow */}
      {!hasMessages && (
        <div className="flex gap-1">
          <button
            onClick={() => setMode("quick")}
            className={`text-[10px] uppercase tracking-widest px-3 py-1 rounded transition-colors ${
              mode === "quick"
                ? "bg-steel text-[#0A0A0A]"
                : "bg-card border border-card-border text-muted hover:text-white"
            }`}
          >
            Quick Estimate
          </button>
          <button
            onClick={() => setMode("guided")}
            className={`text-[10px] uppercase tracking-widest px-3 py-1 rounded transition-colors ${
              mode === "guided"
                ? "bg-steel text-[#0A0A0A]"
                : "bg-card border border-card-border text-muted hover:text-white"
            }`}
          >
            Guided Mode
          </button>
        </div>
      )}

      {/* Mode description */}
      {compact ? null : (
      <p className="text-[10px] text-muted">
        {mode === "quick"
          ? "Paste a brief + generate an estimate immediately. Best for when you have the key details."
          : "Prices a range when details are missing, then asks one question to narrow it. Better for vague or complex briefs."}
      </p>
      )}

      {/* Description input: shown before first message */}
      {!hasMessages && (
        <div className="space-y-2">
          <label htmlFor="aiestimate-panel-project-brief" className="text-[9px] uppercase tracking-widest text-muted block">
            Project Brief
          </label>
          <textarea id="aiestimate-panel-project-brief"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g., 2-day brand video for a tech startup in Dallas. CEO interview, b-roll at their office, product shots. Needs color grade and basic motion graphics. Deliver 2-minute hero video + 3 social cuts."
            rows={5}
            className="w-full bg-card border border-card-border rounded px-3 py-2 text-sm text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50 resize-none"
          />
        </div>
      )}

      {/* Generate button */}
      {!hasMessages && (
        <button
          onClick={handleGenerate}
          disabled={!description.trim() || isStreaming}
          className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-4 py-2 rounded hover:bg-white transition-colors disabled:opacity-50"
        >
          {isStreaming ? "Generating..." : "Generate Estimate"}
        </button>
      )}

      {/* Conversation messages: streaming indicator is rendered INSIDE this
          scroll container (as the last child before the sentinel ref) so the
          auto-scroll brings the "still working" status along with the user
          instead of leaving it above the fold. */}
      {hasMessages && (
        <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
          {messages.map((msg) => {
            const textParts = msg.parts.filter((p) => p.type === "text");
            if (textParts.length === 0) return null;
            return (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded px-3 py-2 text-xs ${
                    msg.role === "user"
                      ? "bg-white/10 text-white"
                      : "bg-card border border-card-border text-white/90"
                  }`}
                >
                  {textParts.map((p, i) => (
                    <span key={i}>{p.type === "text" ? p.text : ""}</span>
                  ))}
                </div>
              </div>
            );
          })}

          {/* In-progress status lives inside the conversation so it stays
              visible wherever the auto-scroll lands the user. */}
          {isStreaming && !compact && (
            <div className="bg-white/5 border border-card-border rounded px-4 py-3 flex items-center gap-3">
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="w-2 h-2 rounded-full bg-steel animate-pulse" />
                <div className="w-2 h-2 rounded-full bg-steel animate-pulse [animation-delay:150ms]" />
                <div className="w-2 h-2 rounded-full bg-steel animate-pulse [animation-delay:300ms]" />
              </div>
              <span className="text-xs text-white">
                {progress.stage
                  ? ESTIMATOR_STAGE_LABELS[progress.stage]
                  : mode === "quick"
                    ? "Building estimate..."
                    : "Analyzing brief..."}
              </span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div className="bg-black/5 border border-red-500/40 rounded px-4 py-3">
          <span className="text-xs text-red-700 block mb-2">
            {/* tenantStreamErrorMessage masks every non-credit failure as the
                literal string "error", which is truthy, so the `||` fallback
                here never fired and an anonymous visitor read the bare word
                "error". Render the paused-capacity message verbatim when that
                is what it is, and human copy for everything else. Same shape as
                components/admin/AIEstimatePanel.tsx. */}
            {isCreditsExhaustedMessage(error.message)
              ? error.message
              : "Failed to generate estimate. Try again."}
          </span>
          <div className="flex gap-2">
            <button
              onClick={handleRetry}
              className="text-[10px] uppercase tracking-widest bg-black/5 text-red-700 border border-red-500/40 hover:bg-black/10 px-3 py-1 rounded transition-colors"
            >
              Retry
            </button>
            <button
              onClick={handleStartOver}
              className="text-[10px] uppercase tracking-widest text-red-700/70 hover:text-red-600 px-3 py-1 transition-colors"
            >
              Start Over
            </button>
          </div>
        </div>
      )}

      {/* The estimate was built and then rejected. Say so, rather than
          blaming the brief with the amber "provide more detail" notice. */}
      {estimateToolFailed && !isStreaming && !estimateGenerated && (
        <div className="bg-black/5 border border-red-500/40 rounded px-4 py-3">
          <span className="text-xs text-red-700 block mb-2">
            The estimate was built but could not be read back, so nothing was
            loaded. Retry to run it again.
          </span>
          <div className="flex gap-2">
            <button
              onClick={handleRetry}
              className="text-[10px] uppercase tracking-widest bg-black/5 text-red-700 border border-red-500/40 hover:bg-black/10 px-3 py-1 rounded transition-colors"
            >
              Retry
            </button>
            <button
              onClick={handleStartOver}
              className="text-[10px] uppercase tracking-widest text-red-700/70 hover:text-red-600 px-3 py-1 transition-colors"
            >
              Start Over
            </button>
          </div>
        </div>
      )}

      {/* Stream completed but no estimate produced */}
      {streamDoneNoResult && !error && !estimateGenerated && !isStreaming && (
        <div className="bg-black/5 border border-amber-700/40 rounded px-4 py-3">
          <span className="text-xs text-amber-700 block mb-2">
            No estimate was generated. Try again or provide more detail.
          </span>
          <div className="flex gap-2">
            <button
              onClick={handleRetry}
              className="text-[10px] uppercase tracking-widest bg-black/5 text-amber-700 border border-amber-700/40 hover:bg-black/10 px-3 py-1 rounded transition-colors"
            >
              Retry
            </button>
            <button
              onClick={handleStartOver}
              className="text-[10px] uppercase tracking-widest text-amber-700/70 hover:text-amber-600 px-3 py-1 transition-colors"
            >
              Start Over
            </button>
          </div>
        </div>
      )}

      {/* Follow-up question: narrows the estimate on the next turn */}
      {pendingQuestion && !isStreaming && (
        <div className="bg-blue-500/10 border border-blue-700/30 rounded p-3 space-y-3">
          <div>
            {estimateGenerated && (
              <p className="text-[10px] uppercase tracking-widest text-muted mb-1">
                Narrow the range
              </p>
            )}
            <p className="text-xs text-white mb-1">{pendingQuestion.text}</p>
            {pendingQuestion.context && (
              <p className="text-[10px] text-muted">{pendingQuestion.context}</p>
            )}
          </div>
          {pendingQuestion.options && pendingQuestion.options.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {pendingQuestion.options.map((opt) => (
                <button
                  key={opt}
                  onClick={() => handleOptionClick(opt)}
                  className="text-[10px] uppercase tracking-widest px-3 py-1 rounded border border-blue-700/40 text-blue-700 hover:bg-black/5 transition-colors"
                >
                  {opt}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex gap-2">
              <input aria-label="Type your answer..."
                type="text"
                placeholder="Type your answer..."
                className="flex-1 bg-card border border-card-border rounded px-3 py-1.5 text-xs text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.currentTarget.value.trim()) {
                    handleOptionClick(e.currentTarget.value.trim());
                    e.currentTarget.value = "";
                  }
                }}
              />
              <button
                onClick={(e) => {
                  const input = e.currentTarget
                    .previousElementSibling as HTMLInputElement;
                  if (input?.value.trim()) {
                    handleOptionClick(input.value.trim());
                    input.value = "";
                  }
                }}
                className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors"
              >
                Send
              </button>
            </div>
          )}
        </div>
      )}

      {/* Empty estimate warning */}
      {estimateGenerated && !isStreaming && emptyEstimate && (
        <div className="bg-black/5 border border-amber-700/40 rounded px-4 py-2">
          <span className="text-xs text-amber-700">
            The AI returned no line items. Try providing more detail in your project description.
          </span>
        </div>
      )}

      {/* Success banner */}
      {estimateGenerated && !isStreaming && !emptyEstimate && (
        <div className="bg-black/5 border border-green-700/40 rounded px-4 py-2 flex items-center justify-between">
          <span className="text-xs text-green-700">
            Estimate generated. Review and save below.
          </span>
          <button
            onClick={handleStartOver}
            className="text-[10px] uppercase tracking-widest text-green-700 hover:text-green-600 transition-colors"
          >
            Start Over
          </button>
        </div>
      )}
      <EstimatePreviewWindow
        active={isStreaming}
        done={!isStreaming}
        progress={progress}
      />
    </div>
  );
}
