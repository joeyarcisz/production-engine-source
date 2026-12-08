"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { dollarsToCents, formatCents } from "@/lib/money";
import AIEstimatePanel from "@/components/admin/AIEstimatePanel";
import EstimateBuilder from "../EstimateBuilder";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import EstimateCalibrationNote from "@/components/EstimateCalibrationNote";
import type { EstimatePriceChecks } from "@/lib/estimate-price-check";
import {
  ESTIMATE_DRAFT_CHANGE_EVENT,
  NEW_ESTIMATE_DRAFT_STORAGE_KEY,
  parseEstimateDraft,
} from "@/lib/estimate-draft";

function subscribeToEstimateDraftChanges(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  window.addEventListener("storage", callback);
  window.addEventListener(ESTIMATE_DRAFT_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(ESTIMATE_DRAFT_CHANGE_EVENT, callback);
  };
}

function hasRecoverableEstimateDraftSnapshot(): boolean {
  if (typeof window === "undefined") return false;

  try {
    return parseEstimateDraft(window.localStorage.getItem(NEW_ESTIMATE_DRAFT_STORAGE_KEY)) !== null;
  } catch {
    return false;
  }
}

interface AIEstimateLineItem {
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

type AIEstimatePathKey = "minimum" | "right" | "premium";

interface AIEstimatePath {
  summary: string;
  shootDays: number;
  crewShape: string;
  lineItems: AIEstimateLineItem[];
  notIncluded: string[];
  whyTheseNumbers: string;
  confidence: "high" | "medium" | "low";
}

interface AIEstimateData {
  title: string;
  projectType: string;
  market: string;
  paths: Record<AIEstimatePathKey, AIEstimatePath>;
  recommendedPath: AIEstimatePathKey;
  recommendationReason: string;
  priceMovers: string[];
  warnings: string[];
  assumptions: string[];
  terms: string[];
  priceChecks?: EstimatePriceChecks;
}

const PATH_ORDER: AIEstimatePathKey[] = ["minimum", "right", "premium"];

const PATH_LABELS: Record<AIEstimatePathKey, string> = {
  minimum: "Minimum",
  right: "Recommended",
  premium: "Premium",
};

// To the cent, like the builder below it; whole dollars made the two disagree.
const fmt = (n: number) => formatCents(dollarsToCents(n));

/**
 * The option's exclusions, terms and assumptions, as the estimate's client
 * notes. They used to stay on this page and vanish once the estimate saved.
 */
function seededClientNotes(data: AIEstimateData, path: AIEstimatePath): string {
  const sections: [string, string[]][] = [
    ["Not included", path.notIncluded],
    ["Terms", data.terms ?? []],
    ["Assumptions", data.assumptions],
  ];
  return sections
    .filter(([, items]) => items.length > 0)
    .map(([heading, items]) => `${heading}:\n${items.map((i) => `- ${i}`).join("\n")}`)
    .join("\n\n");
}

function pathTotal(path: AIEstimatePath): number {
  return path.lineItems.reduce((sum, li) => sum + (li.lineTotal || 0), 0);
}

function confidenceBadgeClass(confidence: AIEstimatePath["confidence"]): string {
  if (confidence === "high") return "bg-black/5 text-green-700 border-green-700/40";
  if (confidence === "medium") return "bg-black/5 text-amber-700 border-amber-700/40";
  return "bg-black/5 text-red-700 border-red-500/40";
}

export default function NewEstimatePage() {
  const [aiData, setAiData] = useState<AIEstimateData | null>(null);
  const [selectedPath, setSelectedPath] = useState<AIEstimatePathKey>("right");
  const [showManual, setShowManual] = useState(false);
  const [aiStreaming, setAiStreaming] = useState(false);
  const hasRecoverableDraft = useSyncExternalStore(
    subscribeToEstimateDraftChanges,
    hasRecoverableEstimateDraftSnapshot,
    () => false,
  );
  const [restoreDraftOnMount, setRestoreDraftOnMount] = useState(false);
  const [saved, setSaved] = useState<{ id: string; number: string | null } | null>(null);
  const [seededLinesEdited, setSeededLinesEdited] = useState(false);
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  // Once the estimate exists, the address names it (reload and links work) and
  // the options lock: a different option now would seed a fresh, unsaved
  // builder, and saving that made a second estimate.
  const handleCreated = useCallback((id: string, number: string | null) => {
    setSaved({ id, number });
    window.history.replaceState(null, "", `/app/estimates/${id}`);
  }, []);

  async function choosePath(key: AIEstimatePathKey) {
    if (saved || key === selectedPath) return;
    if (
      seededLinesEdited &&
      !(await confirm({
        message: `Switch to the ${PATH_LABELS[key]} option? Your changes to the current lines will be replaced.`,
      }))
    ) {
      return;
    }
    setSeededLinesEdited(false);
    setSelectedPath(key);
  }

  const handleEstimateGenerated = (data: AIEstimateData | null) => {
    setAiData(data);
    setSelectedPath(data?.recommendedPath ?? "right");
  };

  const activePath = aiData ? aiData.paths[selectedPath] : null;

  // Memoize initialData to prevent re-renders from resetting user edits in
  // EstimateBuilder. Switching paths intentionally reseeds the builder (the
  // builder is keyed on the selected path below).
  const stableInitialData = useMemo(
    () =>
      aiData && activePath
        ? {
            title: aiData.title,
            shootDays: activePath.shootDays,
            lineItems: activePath.lineItems,
            clientNotes: seededClientNotes(aiData, activePath),
          }
        : undefined,
    [aiData, activePath]
  );

  if (showManual) {
    return (
      <EstimateBuilder
        restoreDraftOnMount={restoreDraftOnMount}
        onBack={() => {
          setShowManual(false);
          setRestoreDraftOnMount(false);
        }}
      />
    );
  }

  return (
    <>
      {ConfirmDialogEl}
      <AdminPaperPage width="wide" className={aiData ? "pb-0" : undefined}>
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          AI Estimator
        </h1>
        <button
          onClick={() => {
            setRestoreDraftOnMount(false);
            setShowManual(true);
          }}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors"
        >
          Manual Builder →
        </button>
      </div>

      {/* AI input panel */}
      <AIEstimatePanel onEstimateGenerated={handleEstimateGenerated} onStreamingChange={setAiStreaming} />

      {hasRecoverableDraft && !aiData && (
        <div className="bg-black/5 border border-amber-700/40 rounded px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-amber-700">
            Unsaved estimate draft found. Recover it before starting a new estimate.
          </span>
          <button
            type="button"
            onClick={() => {
              setRestoreDraftOnMount(true);
              setShowManual(true);
            }}
            className="text-[10px] uppercase tracking-widest bg-black/5 text-amber-700 border border-amber-700/40 px-3 py-1 rounded hover:bg-black/10 transition-colors"
          >
            Recover Draft
          </button>
        </div>
      )}

      {/* AI Analysis panel: shown when estimate is generated */}
      {aiData && activePath && (
        <div className="bg-card border border-card-border rounded p-4 space-y-4">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            AI Analysis
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Project type */}
            <div>
              <div className="text-[9px] uppercase tracking-widest text-muted mb-1">
                Project Type
              </div>
              <div className="text-xs text-white">{aiData.projectType}</div>
            </div>

            {/* Market */}
            <div>
              <div className="text-[9px] uppercase tracking-widest text-muted mb-1">
                Market
              </div>
              <div className="text-xs text-white">{aiData.market}</div>
            </div>
          </div>

          {/* Path picker: the selected path seeds the builder below */}
          <div>
            <div className="text-[9px] uppercase tracking-widest text-muted mb-1.5">
              Estimate Paths
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Estimate path">
              {PATH_ORDER.map((key) => {
                const path = aiData.paths[key];
                const selected = key === selectedPath;
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => void choosePath(key)}
                    disabled={saved !== null && !selected}
                    className={`text-left rounded border p-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      selected
                        ? "border-steel bg-white/5"
                        : "border-card-border bg-card hover:border-steel/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                        {PATH_LABELS[key]}
                      </span>
                      {key === aiData.recommendedPath && (
                        <span className="text-[9px] uppercase tracking-widest text-steel">
                          Recommended
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-sm font-bold tabular-nums text-white">
                      {fmt(pathTotal(path))}
                    </div>
                    <div className="mt-1 text-[10px] text-muted">
                      {path.shootDays} shoot {path.shootDays === 1 ? "day" : "days"} · {path.crewShape}
                    </div>
                    <span
                      className={`mt-2 inline-block text-[9px] uppercase tracking-widest px-1.5 py-0.5 rounded border ${confidenceBadgeClass(path.confidence)}`}
                    >
                      {path.confidence}
                    </span>
                  </button>
                );
              })}
            </div>
            {saved && (
              <p className="mt-2 text-xs text-amber-700">
                Saved as {saved.number ?? "a new estimate"}. The options are locked now; keep editing it below.
              </p>
            )}
            <p className="mt-2 text-xs text-chrome">{aiData.recommendationReason}</p>
            <EstimateCalibrationNote check={aiData.priceChecks?.[selectedPath]} surface="paper" />
          </div>

          {/* Selected path detail */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="text-[9px] uppercase tracking-widest text-muted mb-1.5">
                Why these numbers
              </div>
              <p className="text-xs text-chrome">{activePath.whyTheseNumbers}</p>
            </div>
            {activePath.notIncluded.length > 0 && (
              <div>
                <div className="text-[9px] uppercase tracking-widest text-muted mb-1.5">
                  Not included in this path
                </div>
                <ul className="space-y-1">
                  {activePath.notIncluded.map((item, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-chrome">
                      <span className="text-muted shrink-0 mt-0.5">·</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Price movers */}
          {aiData.priceMovers.length > 0 && (
            <div>
              <div className="text-[9px] uppercase tracking-widest text-muted mb-1.5">
                What moves the price
              </div>
              <ul className="space-y-1">
                {aiData.priceMovers.map((mover, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-chrome">
                    <span className="text-muted shrink-0 mt-0.5">·</span>
                    {mover}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Terms */}
          {(aiData.terms ?? []).length > 0 && (
            <div>
              <div className="text-[9px] uppercase tracking-widest text-muted mb-1.5">
                Terms
              </div>
              <ul className="space-y-1">
                {(aiData.terms ?? []).map((term, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-chrome">
                    <span className="text-muted shrink-0 mt-0.5">·</span>
                    {term}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Assumptions */}
          {aiData.assumptions.length > 0 && (
            <div>
              <div className="text-[9px] uppercase tracking-widest text-muted mb-1.5">
                Assumptions
              </div>
              <ul className="space-y-1">
                {aiData.assumptions.map((a, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-chrome">
                    <span className="text-muted shrink-0 mt-0.5"></span>
                    {a}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Warnings */}
          {aiData.warnings.length > 0 && (
            <div className="bg-black/5 border border-amber-700/40 rounded p-3">
              <div className="text-[9px] uppercase tracking-widest text-amber-700 mb-1.5">
                Warnings
              </div>
              <ul className="space-y-1">
                {aiData.warnings.map((w, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-amber-700/80">
                    <span className="shrink-0 mt-0.5">!</span>
                    {w}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      </AdminPaperPage>

      {/* Estimate builder: seeded from the selected path; switching paths reseeds */}
      {aiData && (
        <EstimateBuilder
          key={selectedPath}
          initialData={stableInitialData}
          aiStreaming={aiStreaming}
          onCreated={handleCreated}
          onSeededLinesEditedChange={setSeededLinesEdited}
        />
      )}
    </>
  );
}
