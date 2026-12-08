"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import type { ProjectBudgetDetail } from "@/lib/production-types";
import {
  budgetSummary,
  formatCurrency,
  formatMarginPercent,
  lineGrandTotal,
  marginCalc,
  type BudgetSummary,
} from "@/lib/budget-utils";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { hasConfiguredTargetMargin } from "@/lib/finance-trust";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

/**
 * Phase 9: Quick What-If Calculator.
 *
 * Pre-Scenario-tier modeling. The on-set LP needs to answer "if I add this,
 * does it fit in the line?" in seconds, without spinning up a formal
 * BudgetScenario record. This panel lets them stack inline deltas (preset
 * adjustments + custom) and see the projected margin change in real time.
 *
 * Pure client-side compute on top of marginCalc(). No API calls. The user
 * decides whether to actually commit the change by editing budget line items
 * directly. This is the rapid-decision tool, not the formal modeling tool.
 */

interface Props {
  budget: ProjectBudgetDetail;
  baseSummary: BudgetSummary;
  /** Project ID for save/load persistence (Phase 5). */
  projectId: string;
}

interface SavedScenario {
  id: string;
  name: string;
  kind: "what_if" | "upside" | "downside" | "client_ask";
  notes: string | null;
  deltaJson: Delta[];
}

interface Delta {
  id: string;
  label: string;
  amount: number;
  category: string;
}

interface PresetTemplate {
  id: string;
  label: string;
  description: string;
  category: string;
  /** Either a fixed amount or a function that derives from the budget. */
  compute: (b: ProjectBudgetDetail) => number;
}

/**
 * Preset deltas. Derived from the actual budget where possible so the math
 * reflects this project's rates rather than industry averages: much more
 * useful for an LP making a real decision.
 */
const PRESETS: PresetTemplate[] = [
  {
    id: "add_day",
    label: "+1 shoot day",
    description: "Average daily B+C cost",
    category: "B",
    compute: (b) => {
      // Sum B + C grand totals divided by total days
      const bcLines = b.lineItems.filter((li) => li.category === "B" || li.category === "C");
      if (bcLines.length === 0) return 0;
      const totalDays = Math.max(...bcLines.map((li) => li.days || 1), 1);
      const bcTotal = bcLines.reduce((sum, li) => sum + lineGrandTotal(li), 0);
      return Math.round(bcTotal / totalDays);
    },
  },
  {
    id: "add_cam_op",
    label: "+1 cam op (1 day)",
    description: "Camera op day rate from your budget",
    category: "B",
    compute: (b) => {
      // Find a camera-ish line item in B to grab the rate
      const camLine = b.lineItems.find(
        (li) =>
          li.category === "B" &&
          /camera op|cam op|operator|dp|dop/i.test(li.description),
      );
      return camLine ? Math.round(camLine.rate) : 1500;
    },
  },
  {
    id: "add_b_cam",
    label: "+B-camera package",
    description: "25% of camera package estimate",
    category: "G",
    compute: (b) => {
      const camPkg = b.lineItems.find(
        (li) => li.category === "G" && /camera/i.test(li.description),
      );
      if (camPkg) {
        const total = camPkg.rate * camPkg.quantity * camPkg.days;
        return Math.round(total * 0.25);
      }
      return 2500;
    },
  },
  {
    id: "add_stunt_half",
    label: "+stunt double (½ day)",
    description: "50% of typical talent day rate",
    category: "C",
    compute: (b) => {
      const talent = b.lineItems.find((li) => li.category === "C" && li.rate > 0);
      return talent ? Math.round(talent.rate * 0.5) : 750;
    },
  },
  {
    id: "add_catering",
    label: "+catering uplift",
    description: "$15/head × 30 = $450/day",
    category: "F",
    compute: () => 450,
  },
];

const labelClasses =
  "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

export default function WhatIfPanel({ budget, baseSummary, projectId }: Props) {
  const [deltas, setDeltas] = useState<Delta[]>([]);
  const [customLabel, setCustomLabel] = useState("");
  const [customAmount, setCustomAmount] = useState("");
  const [collapsed, setCollapsed] = useState(true);

  // Phase 5: saved scenarios persistence
  const [savedScenarios, setSavedScenarios] = useState<SavedScenario[]>([]);
  const [loadedScenarioId, setLoadedScenarioId] = useState<string | null>(null);
  const [saveName, setSaveName] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [scenariosError, setScenariosError] = useState<string | null>(null);
  const [reloadingScenarios, setReloadingScenarios] = useState(false);

  // A failed load used to leave savedScenarios empty, which hides the whole
  // "Saved scenarios" row. An LP whose named scenarios did not load read that
  // as never having saved one and modelled the same deltas again.
  const loadScenarios = useCallback(async () => {
    setReloadingScenarios(true);
    setScenariosError(null);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/scenarios`);
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Saved scenarios could not be loaded."),
        );
      }
      const rows = (await res.json()) as SavedScenario[];
      setSavedScenarios(Array.isArray(rows) ? rows : []);
    } catch (error) {
      setScenariosError(loadFailureMessage(error, "saved scenarios"));
    } finally {
      setReloadingScenarios(false);
    }
  }, [projectId]);

  useEffect(() => {
    // The loader owns its own in-flight and error state, so a retry can re-run it.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    void loadScenarios();
  }, [loadScenarios]);

  const totalDelta = useMemo(
    () => deltas.reduce((sum, d) => sum + d.amount, 0),
    [deltas],
  );

  // Re-compute margin with the adjusted cost estimate. We re-run marginCalc
  // (not budgetSummary) so we don't pay the full category re-roll for a
  // simple cost addition, and crucially we preserve the same burden math
  // (Phase 7) since it's already baked into baseSummary.
  const projectedSummary = useMemo<BudgetSummary>(() => {
    if (deltas.length === 0) return baseSummary;
    const adjustedCostEstimate = baseSummary.grandTotal + totalDelta;
    const adjustedActual = baseSummary.hasAnyActuals ? baseSummary.totalActual : null;
    const newMargin = marginCalc(
      budget,
      { costEstimate: adjustedCostEstimate, costActual: adjustedActual },
      {
        burdenAmount: baseSummary.burdenAmount,
        burdenEnabled: !baseSummary.margin.isUnloaded,
      },
    );
    return {
      ...baseSummary,
      grandTotal: adjustedCostEstimate,
      loadedGrandTotal: adjustedCostEstimate + baseSummary.burdenAmount,
      margin: newMargin,
    };
  }, [deltas, totalDelta, baseSummary, budget]);

  const m = projectedSummary.margin;
  const burdenEnabled = !m.isUnloaded;
  const projectedMarginAmount = burdenEnabled ? m.marginEstimateLoaded : m.marginEstimate;
  const projectedMarginPercent = burdenEnabled
    ? m.marginPercentEstimateLoaded
    : m.marginPercentEstimate;
  const projectedMeetsTarget = burdenEnabled ? m.meetsTargetLoaded : m.meetsTarget;

  const baseMargin = baseSummary.margin;
  const baseMarginAmount = burdenEnabled
    ? baseMargin.marginEstimateLoaded
    : baseMargin.marginEstimate;
  const baseMarginPercent = burdenEnabled
    ? baseMargin.marginPercentEstimateLoaded
    : baseMargin.marginPercentEstimate;

  const marginDelta = projectedMarginAmount - baseMarginAmount;
  const marginPercentDelta = projectedMarginPercent - baseMarginPercent;

  // Color signal for the projected margin tile.
  let projectedTone = "text-steel";
  if (m.hasClientPrice) {
    if (projectedMarginAmount < 0) projectedTone = "text-red-400";
    else if (projectedMeetsTarget === false) projectedTone = "text-amber-300";
    else if (projectedMeetsTarget === true) projectedTone = "text-green-400";
  }

  function addPreset(preset: PresetTemplate) {
    const amount = preset.compute(budget);
    if (amount <= 0) return;
    setDeltas((prev) => [
      ...prev,
      {
        id: `${preset.id}-${Date.now()}`,
        label: preset.label,
        amount,
        category: preset.category,
      },
    ]);
  }

  function addCustom() {
    const amount = parseFloat(customAmount);
    if (!Number.isFinite(amount) || amount === 0 || !customLabel.trim()) return;
    setDeltas((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        label: customLabel.trim(),
        amount: Math.round(amount),
        category: "custom",
      },
    ]);
    setCustomLabel("");
    setCustomAmount("");
  }

  function removeDelta(id: string) {
    setDeltas((prev) => prev.filter((d) => d.id !== id));
  }

  function clearAll() {
    setDeltas([]);
    setLoadedScenarioId(null);
  }

  async function saveScenario() {
    if (!saveName.trim() || deltas.length === 0) return;
    setSaveStatus("saving");
    try {
      const res = await fetch(`/api/production/projects/${projectId}/scenarios`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: saveName.trim(),
          deltas,
          // Cache the projected margin so the list view can show it without recomputing
          computedSummary: {
            totalDelta,
            projectedMargin: projectedMarginAmount,
            projectedMarginPercent,
          },
        }),
      });
      if (!res.ok) throw new Error("Save failed");
      const created = (await res.json()) as SavedScenario;
      setSavedScenarios((prev) => [created, ...prev]);
      setLoadedScenarioId(created.id);
      setSaveName("");
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 2000);
    } catch {
      setSaveStatus("error");
    }
  }

  function loadScenario(id: string) {
    const s = savedScenarios.find((x) => x.id === id);
    if (!s) return;
    setDeltas(s.deltaJson);
    setLoadedScenarioId(s.id);
    setSaveName(s.name);
    setCollapsed(false);
  }

  async function deleteScenario(id: string) {
    if (!confirm("Archive this scenario?")) return;
    try {
      const res = await fetch(`/api/production/projects/${projectId}/scenarios/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not archive the scenario. Try again."),
        );
      }
      setSavedScenarios((prev) => prev.filter((s) => s.id !== id));
      if (loadedScenarioId === id) {
        setLoadedScenarioId(null);
        setDeltas([]);
        setSaveName("");
      }
    } catch (error) {
      // The chip stays on screen when the DELETE fails. Without this the LP
      // reads that as a mis-click and clicks again, on a scenario the server
      // still holds.
      toast.error(
        displayErrorMessage(error, "Could not archive the scenario. Try again."),
      );
    }
  }

  // No client price set → can't do meaningful margin what-ifs.
  if (!m.hasClientPrice) return null;

  return (
    <div className="dashboard-card">
      <button
        onClick={() => setCollapsed((c) => !c)}
        className="w-full dashboard-card-header text-left flex items-center"
      >
        <span className="text-muted text-[10px] mr-2">{collapsed ? "▶" : "▼"}</span>
        <h2 className={labelClasses}>What-If</h2>
        {deltas.length > 0 && (
          <span className="ml-3 text-[10px] text-amber-300">
            {deltas.length} change{deltas.length === 1 ? "" : "s"} · +
            {formatCurrency(totalDelta)}
          </span>
        )}
        <span className="ml-auto text-[10px] text-muted/60">
          Model adds without committing
        </span>
      </button>

      {!collapsed && (
        <div className="dashboard-card-body space-y-4">
          {/* Saved scenarios: Phase 5 */}
          {scenariosError ? (
            <div>
              <p className={labelClasses + " mb-2"}>Saved scenarios</p>
              <LoadFailureNotice
                compact
                what="saved scenarios"
                detail={scenariosError}
                retrying={reloadingScenarios}
                onRetry={() => void loadScenarios()}
              />
            </div>
          ) : null}
          {!scenariosError && savedScenarios.length > 0 && (
            <div>
              <p className={labelClasses + " mb-2"}>Saved scenarios</p>
              <div className="flex flex-wrap gap-2">
                {savedScenarios.map((s) => (
                  <div
                    key={s.id}
                    className={`flex items-center text-[11px] rounded border ${
                      loadedScenarioId === s.id
                        ? "border-steel text-steel bg-steel/10"
                        : "border-card-border text-chrome"
                    }`}
                  >
                    <button
                      onClick={() => loadScenario(s.id)}
                      className="px-3 py-1.5 hover:text-white transition-colors"
                    >
                      {s.name}
                      <span className="ml-1.5 text-muted/60 text-[10px]">
                        ({s.deltaJson.length} change{s.deltaJson.length === 1 ? "" : "s"})
                      </span>
                    </button>
                    <button
                      onClick={() => deleteScenario(s.id)}
                      className="px-2 py-1.5 text-muted/60 hover:text-red-400 border-l border-card-border/40"
                      title="Archive scenario"
                      aria-label="Archive scenario"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Preset buttons */}
          <div>
            <p className={labelClasses + " mb-2"}>Quick adds</p>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => {
                const previewAmount = p.compute(budget);
                if (previewAmount <= 0) return null;
                return (
                  <button
                    key={p.id}
                    onClick={() => addPreset(p)}
                    className="text-[11px] px-3 py-1.5 rounded border border-card-border text-chrome hover:text-steel hover:border-steel transition-colors"
                    title={p.description}
                  >
                    {p.label}
                    <span className="ml-1.5 text-muted/60">
                      +{formatCurrency(previewAmount)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom delta */}
          <div className="flex flex-wrap items-end gap-2 pt-3 border-t border-card-border/30">
            <div className="flex-1 min-w-[180px]">
              <p className={labelClasses + " mb-1"}>Custom add</p>
              <input aria-label="Custom change description"
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="e.g. extra makeup artist"
                className="w-full bg-transparent text-sm text-white px-2 py-1 border-b border-card-border/40 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 placeholder:text-muted/30"
              />
            </div>
            <div className="w-32">
              <p className={labelClasses + " mb-1"}>Amount $</p>
              <input aria-label="Custom change amount in dollars"
                {...MONEY_INPUT_PROPS}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addCustom();
                }}
                placeholder="0"
                className="w-full bg-transparent text-right text-sm text-white px-2 py-1 border-b border-card-border/40 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 tabular-nums"
              />
            </div>
            <button
              onClick={addCustom}
              disabled={!customLabel.trim() || !customAmount}
              className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors disabled:opacity-30 font-[family-name:var(--font-heading)]"
            >
              Add
            </button>
          </div>

          {/* Active deltas list */}
          {deltas.length > 0 && (
            <div className="pt-3 border-t border-card-border/30 space-y-1.5">
              <div className="flex items-center justify-between mb-1">
                <p className={labelClasses}>Stacked changes</p>
                <button
                  onClick={clearAll}
                  className="text-[10px] text-muted hover:text-red-400 transition-colors"
                >
                  Clear all
                </button>
              </div>
              {deltas.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center text-xs px-2 py-1 rounded bg-card-border/20"
                >
                  <span className="text-[10px] uppercase tracking-widest text-muted/60 w-12">
                    {d.category}
                  </span>
                  <span className="text-steel flex-1">{d.label}</span>
                  <span className="text-amber-300 tabular-nums w-24 text-right">
                    +{formatCurrency(d.amount)}
                  </span>
                  <button
                    onClick={() => removeDelta(d.id)}
                    aria-label="Remove change"
                    className="ml-3 text-muted/60 hover:text-red-400 text-[11px]"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Projected margin tiles: before / after */}
          <div className="pt-4 border-t border-card-border/30">
            <p className={labelClasses + " mb-3"}>
              Margin impact {burdenEnabled ? "(loaded)" : "(unloaded)"}
            </p>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <p className={labelClasses}>Current</p>
                <p className="text-white text-lg font-semibold tabular-nums mt-1">
                  {formatCurrency(baseMarginAmount)}
                </p>
                <p className="text-[10px] text-muted/70 mt-0.5">
                  {formatMarginPercent(baseMarginPercent)}
                </p>
              </div>
              <div>
                <p className={labelClasses}>Projected</p>
                <p
                  className={`text-lg font-semibold tabular-nums mt-1 ${projectedTone}`}
                >
                  {formatCurrency(projectedMarginAmount)}
                </p>
                <p className={`text-[10px] mt-0.5 ${projectedTone}`}>
                  {formatMarginPercent(projectedMarginPercent)}
                  {hasConfiguredTargetMargin(m.marginTargetPercent) && (
                    <span className="text-muted/60 ml-1">
                      / {m.marginTargetPercent.toFixed(0)}%
                    </span>
                  )}
                </p>
              </div>
              <div>
                <p className={labelClasses}>Change</p>
                <p
                  className={`text-lg font-semibold tabular-nums mt-1 ${
                    marginDelta < 0 ? "text-red-400" : "text-muted"
                  }`}
                >
                  {marginDelta > 0 ? "+" : ""}
                  {formatCurrency(marginDelta)}
                </p>
                <p
                  className={`text-[10px] mt-0.5 ${
                    marginPercentDelta < 0 ? "text-red-400" : "text-muted/70"
                  }`}
                >
                  {marginPercentDelta > 0 ? "+" : ""}
                  {marginPercentDelta.toFixed(2)}pp
                </p>
              </div>
            </div>
            {deltas.length > 0 && projectedMeetsTarget === false && baseMargin.meetsTarget !== false && (
              <p className="text-[11px] text-amber-300 mt-3 pt-3 border-t border-card-border/30">
                These changes drop margin below the {m.marginTargetPercent?.toFixed(0)}% target.
              </p>
            )}
            {deltas.length > 0 && projectedMarginAmount < 0 && (
              <p className="text-[11px] text-red-400 mt-3 pt-3 border-t border-card-border/30">
                These changes would push the project to a loss.
              </p>
            )}
          </div>

          {/* Save as scenario: Phase 5 */}
          {deltas.length > 0 && (
            <div className="pt-3 border-t border-card-border/30 flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[200px]">
                <p className={labelClasses + " mb-1"}>Save as scenario</p>
                <input
                  type="text"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") saveScenario(); }}
                  placeholder='e.g. "Cut B-camera", "Client ask v2"'
                  className="w-full bg-transparent text-sm text-white px-2 py-1 border-b border-card-border/40 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 placeholder:text-muted/30"
                />
              </div>
              <button
                onClick={saveScenario}
                disabled={!saveName.trim() || saveStatus === "saving"}
                className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors disabled:opacity-30 font-[family-name:var(--font-heading)]"
              >
                {saveStatus === "saving" ? "Saving..." : saveStatus === "saved" ? "Saved" : "Save"}
              </button>
              {saveStatus === "error" && (
                <span className="text-[10px] text-red-400">Error saving</span>
              )}
            </div>
          )}

          <p className="text-[10px] text-muted/60">
            What-if changes are not committed to the budget. Save them as a named scenario
            to reload later, or edit the budget line items below to make them permanent.
          </p>
        </div>
      )}
    </div>
  );
}

// Re-export budgetSummary so consumers don't have to import from two places.
// (Used by BudgetTab to compute the panel's baseSummary prop.)
export { budgetSummary };
