"use client";

import { useState, useEffect, useMemo, useCallback, useId } from "react";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import Link from "next/link";
import KanbanColumn from "./KanbanColumn";
import KanbanCard from "./KanbanCard";
import SlideOutPanel from "./SlideOutPanel";
import OpportunityQuickPanel from "./OpportunityQuickPanel";
import StageTag from "./StageTag";
import Toast from "./Toast";
import { EmptyState } from "@/components/app/EmptyState";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";
import { OPPORTUNITY_STAGES } from "@/lib/crm-types";
import {
  getOpportunityIntelligence,
  NO_BID_LABEL,
  type OpportunitySignalTone,
} from "@/lib/opportunity-intelligence";
import type { CRMOpportunity } from "@/lib/crm-types";
import type { ClosedStageTotal } from "@/lib/opportunity-stage-groups";
import { isExampleRecordId } from "@/lib/example-project";

interface KanbanBoardProps {
  opportunities: CRMOpportunity[];
  /**
   * True per-stage counts and dollars for the closed half of the pipeline,
   * computed over the whole table. Optional so the board still renders from
   * `opportunities` alone; without it the closed rows fall back to summing
   * whatever loaded, which is only right when everything loaded.
   */
  closedTotals?: ClosedStageTotal[];
  showingAllClosed?: boolean;
}

const ACTIVE_STAGES = OPPORTUNITY_STAGES.filter(
  (s) => s !== "won" && s !== "lost" && s !== "deferred",
);
const CLOSED_STAGES = ["won", "lost", "deferred"] as const;
const WORKSPACE_MODES = [
  {
    id: "opportunities",
    label: "Deals",
    detail: "Jobs you are chasing right now.",
  },
  {
    id: "relationships",
    label: "Clients",
    detail: "Referrals, repeat clients, and how recently you talked.",
  },
  {
    id: "proposals",
    label: "Estimates",
    detail: "Where each estimate stands and how often the bid changed.",
  },
  {
    id: "discovery",
    label: "Inquiries",
    detail: "Leads and briefs still being sized up.",
  },
  {
    id: "revenue",
    label: "Pipeline value",
    detail: "Value, confidence, and how big and doable the job is.",
  },
] as const;

type WorkspaceMode = (typeof WORKSPACE_MODES)[number]["id"];

const PRIORITY_ORDER: Record<string, number> = {
  high: 0,
  "medium-high": 1,
  medium: 2,
  low: 3,
};

function sortOpps(opps: CRMOpportunity[]): CRMOpportunity[] {
  return [...opps].sort((a, b) => {
    const pa = PRIORITY_ORDER[a.priority || ""] ?? 4;
    const pb = PRIORITY_ORDER[b.priority || ""] ?? 4;
    if (pa !== pb) return pa - pb;
    return a.title.localeCompare(b.title);
  });
}

function formatValue(n: number): string {
  if (n === 0) return "$0";
  if (n >= 1000) return `$${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}K`;
  return `$${n}`;
}

function getToneRank(tone: OpportunitySignalTone): number {
  return { strong: 3, steady: 2, watch: 1, weak: 0 }[tone];
}

function matchesMode(
  opportunity: CRMOpportunity,
  mode: WorkspaceMode,
): boolean {
  const intelligence = getOpportunityIntelligence(opportunity);
  if (mode === "opportunities") return true;
  if (mode === "relationships") {
    return (
      intelligence.relationshipStrength.label === "Repeat client" ||
      intelligence.relationshipStrength.label === "Referral"
    );
  }
  if (mode === "proposals") {
    return (
      opportunity.stage === "proposal" ||
      opportunity.stage === "negotiation" ||
      opportunity.stage === "waiting_client_feedback" ||
      (opportunity.estimates?.length ?? 0) > 0
    );
  }
  if (mode === "discovery") {
    return (
      opportunity.stage === "lead" ||
      opportunity.stage === "qualification" ||
      (opportunity.briefs?.length ?? 0) > 0
    );
  }
  return (
    (opportunity.estimatedValueHigh ?? opportunity.estimatedValueLow ?? 0) >
      0 || getToneRank(intelligence.strategicValue.tone) >= 2
  );
}

export default function KanbanBoard({
  opportunities: initialOpps,
  closedTotals,
  showingAllClosed = false,
}: KanbanBoardProps) {
  const [opportunities, setOpportunities] = useState(initialOpps);
  // Which server list the state above was seeded from. See the reset below.
  const [seededFrom, setSeededFrom] = useState(initialOpps);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedOpp, setSelectedOpp] = useState<CRMOpportunity | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [expandedClosed, setExpandedClosed] = useState<Set<string>>(new Set());
  const [isMobile, setIsMobile] = useState(false);
  const [mode, setMode] = useState<WorkspaceMode>("opportunities");

  // Detect mobile for disabling drag
  useEffect(() => {
    function handleResize() {
      setIsMobile(window.innerWidth < 1024);
    }
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Take the server's word when it sends a different list.
  //
  // `useState(initialOpps)` reads its argument once, on mount. "Load all N"
  // under the closed rows is a soft navigation to the same route, so React
  // keeps this component mounted: the props carried all 30 closed rows while
  // the state still held the 25-row window. The offer to load them vanished,
  // because that reads `showingAllClosed` straight off props, and the cards
  // did not change. A producer clicking "Load all 30" watched the link
  // disappear and got the same 25 rows, with nothing admitting it had done
  // nothing.
  //
  // Adjusted during render rather than in an effect, which is what React
  // documents for resetting state when a prop changes and what this repo's
  // react-hooks/set-state-in-effect rule requires. The comparison is on array
  // identity, which only changes when the server renders again, so an
  // in-flight optimistic stage edit is never undone by this.
  if (seededFrom !== initialOpps) {
    setSeededFrom(initialOpps);
    setOpportunities(initialOpps);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );
  // dnd-kit falls back to a module counter for the aria-describedby id, which
  // differs between server and client. useId is stable across hydration.
  const dndId = useId();

  const grouped = useMemo(() => {
    const map = new Map<string, CRMOpportunity[]>();
    for (const stage of OPPORTUNITY_STAGES) {
      map.set(stage, []);
    }
    for (const opp of opportunities.filter((item) => matchesMode(item, mode))) {
      const list = map.get(opp.stage);
      if (list) list.push(opp);
    }
    return map;
  }, [mode, opportunities]);

  const modeCounts = useMemo(() => {
    return Object.fromEntries(
      WORKSPACE_MODES.map((item) => [
        item.id,
        opportunities.filter((opportunity) => matchesMode(opportunity, item.id))
          .length,
      ]),
    ) as Record<WorkspaceMode, number>;
  }, [opportunities]);

  const intelligenceSummary = useMemo(() => {
    const active = opportunities.filter(
      (opportunity) =>
        !CLOSED_STAGES.includes(
          opportunity.stage as (typeof CLOSED_STAGES)[number],
        ),
    );
    const proposalActive = active.filter((opportunity) => {
      const intelligence = getOpportunityIntelligence(opportunity);
      return (
        intelligence.proposalStatus.label !== NO_BID_LABEL ||
        opportunity.stage === "proposal" ||
        opportunity.stage === "negotiation"
      );
    }).length;
    const slowing = active.filter((opportunity) => {
      const intelligence = getOpportunityIntelligence(opportunity);
      return (
        intelligence.relationshipMomentum.tone === "watch" ||
        intelligence.relationshipMomentum.tone === "weak"
      );
    }).length;
    const highStrategic = active.filter(
      (opportunity) =>
        getOpportunityIntelligence(opportunity).strategicValue.tone ===
        "strong",
    ).length;

    return { active: active.length, proposalActive, slowing, highStrategic };
  }, [opportunities]);

  const activeOpp = activeId
    ? opportunities.find((o) => o.id === activeId) || null
    : null;

  function handleDragStart(event: DragStartEvent) {
    setActiveId(event.active.id as string);
  }

  async function handleDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;

    const oppId = active.id as string;
    const dropData = over.data.current as { stage?: string } | undefined;
    const newStage = dropData?.stage;
    if (!newStage) return;

    const opp = opportunities.find((o) => o.id === oppId);
    if (!opp || opp.stage === newStage) return;

    // Optimistic update
    setOpportunities((prev) =>
      prev.map((o) => (o.id === oppId ? { ...o, stage: newStage } : o)),
    );
    if (selectedOpp?.id === oppId) {
      setSelectedOpp((prev) => (prev ? { ...prev, stage: newStage } : null));
    }

    try {
      const res = await fetch(`/api/people/opportunities/${oppId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: newStage }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The stage change could not be saved. Try again.",
          ),
        );
      }
      setToastMessage("Stage updated");
    } catch (error) {
      // The drop redrew the card in the new column AND, when the quick panel
      // is open on that opportunity, redrew its stage too. The old revert put
      // the board back but left the open panel showing the stage the server
      // rejected. Undo both, then say so: a silent revert reads as a mis-drop.
      setOpportunities((prev) =>
        prev.map((o) => (o.id === oppId ? { ...o, stage: opp.stage } : o)),
      );
      if (selectedOpp?.id === oppId) {
        setSelectedOpp((prev) => (prev ? { ...prev, stage: opp.stage } : null));
      }
      setToastMessage(
        displayErrorMessage(
          error,
          "The stage change could not be saved. Try again.",
        ),
      );
    }
  }

  const handleStageChange = useCallback((oppId: string, newStage: string) => {
    setOpportunities((prev) =>
      prev.map((o) => (o.id === oppId ? { ...o, stage: newStage } : o)),
    );
  }, []);

  function toggleClosedStage(stage: string) {
    setExpandedClosed((prev) => {
      const next = new Set(prev);
      if (next.has(stage)) next.delete(stage);
      else next.add(stage);
      return next;
    });
  }

  // Filter active stages to only those with opportunities.
  //
  // On a workspace with no opportunities this is the EMPTY array, so the board
  // region below used to map over nothing and render literally nothing: a
  // brand-new tenant opened /app/pipeline and found a gap where the product is.
  // The zero case is handled explicitly at the map, not by removing the filter.
  const populatedActiveStages = ACTIVE_STAGES.filter(
    (s) => (grouped.get(s)?.length || 0) > 0,
  );

  return (
    <>
      <div className="rounded-sm border border-card-border bg-card p-3 sm:p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-3xl">
            <p className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
              View
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {WORKSPACE_MODES.map((item) => {
                const selected = item.id === mode;
                return (
                  <button
                    key={item.id}
                    onClick={() => setMode(item.id)}
                    className={`rounded-sm border px-3 py-2 text-left transition-colors ${
                      selected
                        ? "border-steel bg-steel/10 text-white"
                        : "border-card-border text-muted hover:border-[#555] hover:text-chrome"
                    }`}
                  >
                    <span className="block text-[10px] uppercase tracking-[0.16em] font-[family-name:var(--font-heading)]">
                      {item.label}
                    </span>
                    <span className="mt-1 block text-[10px] leading-relaxed">
                      {modeCounts[item.id]} / {item.detail}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4 lg:min-w-[430px]">
            <SummaryCell
              label="Active"
              value={String(intelligenceSummary.active)}
            />
            <SummaryCell
              label="Bids out"
              value={String(intelligenceSummary.proposalActive)}
            />
            <SummaryCell
              label="Needs attention"
              value={String(intelligenceSummary.slowing)}
            />
            <SummaryCell
              label="Big jobs"
              value={String(intelligenceSummary.highStrategic)}
            />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-[10px] uppercase tracking-[0.2em] text-muted font-[family-name:var(--font-heading)]">
          Deals by stage
        </p>
        <Link
          href="/app/pipeline/new"
          className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors"
        >
          Add a Deal
        </Link>
      </div>

      {/* Kanban Board */}
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        {populatedActiveStages.length === 0 ? (
          <EmptyState
            title="No deals on the board."
            detail="A column appears here once a deal sits in that stage, so the board stays blank until the first deal exists. Add a Deal above starts one. Adding a deal to a client record puts it here too."
          />
        ) : null}

        <div className="flex gap-3 overflow-x-auto pb-4 -mx-4 px-4 sm:-mx-6 sm:px-6">
          {populatedActiveStages.map((stage) => {
            const opps = sortOpps(grouped.get(stage) || []);
            // Example deals show on the board but are fictional, so they
            // never count toward a column's dollar total.
            const nonExampleOpps = opps.filter((o) => !isExampleRecordId(o.id));
            const totalLow = nonExampleOpps.reduce(
              (sum, o) => sum + (o.estimatedValueLow || 0),
              0,
            );
            const totalHigh = nonExampleOpps.reduce(
              (sum, o) => sum + (o.estimatedValueHigh || 0),
              0,
            );
            return (
              <KanbanColumn
                key={stage}
                stage={stage}
                count={opps.length}
                totalLow={totalLow}
                totalHigh={totalHigh}
              >
                {opps.map((opp) => (
                  <KanbanCard
                    key={opp.id}
                    opportunity={opp}
                    onClick={() => setSelectedOpp(opp)}
                    isDragDisabled={isMobile}
                  />
                ))}
              </KanbanColumn>
            );
          })}
        </div>

        {/* Drag overlay (ghost card while dragging) */}
        <DragOverlay>
          {activeOpp ? (
            <div className="bg-black border border-steel/50 rounded p-3 shadow-2xl w-[260px] opacity-90">
              <h3 className="text-sm text-white font-medium truncate">
                {activeOpp.title}
              </h3>
              {activeOpp.company && (
                <p className="text-[11px] text-chrome truncate">
                  {activeOpp.company}
                </p>
              )}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/*
        Won/Lost/Deferred summary rows.

        These read straight off `opportunities` rather than through `grouped`,
        which the workspace mode filters. Every mode describes live work
        ("jobs you are chasing", "referrals", "where each estimate stands"),
        so filtering closed history through them made the Won row report six
        one moment and forty-seven the next with nothing on screen saying why.

        The count and the dollars come from `closedTotals`, which the page
        computes over the whole table. The rows themselves are a recent window,
        so on a workspace with real history these two numbers differ on
        purpose, and the line below the cards says so.
      */}
      <div className="mt-6 space-y-2">
        {CLOSED_STAGES.map((stage) => {
          const opps = opportunities.filter((item) => item.stage === stage);
          const total = closedTotals?.find((item) => item.stage === stage);
          const count = Math.max(total?.count ?? 0, opps.length);
          if (count === 0) return null;
          const totalLow =
            total?.estimatedValueLow ??
            opps.reduce((sum, o) => sum + (o.estimatedValueLow || 0), 0);
          const totalHigh =
            total?.estimatedValueHigh ??
            opps.reduce((sum, o) => sum + (o.estimatedValueHigh || 0), 0);
          const isExpanded = expandedClosed.has(stage);
          const older = count - opps.length;
          return (
            <div key={stage} className="border border-card-border rounded">
              <button
                // The stage tag renders a product label, not the stage key
                // ("Awarded", not "Won"), so a test matching on visible text
                // would be pinning copy. These name the thing itself.
                data-testid={`closed-stage-${stage}`}
                // A disclosure button owes a screen reader the state of the
                // thing it discloses, and the arrow glyph above is decoration
                // that nothing announces.
                aria-expanded={isExpanded}
                onClick={() => toggleClosedStage(stage)}
                className="w-full flex items-center justify-between p-3 hover:bg-[#1B1C1B]/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="text-chrome text-xs">
                    {isExpanded ? "▼" : "▶"}
                  </span>
                  <StageTag stage={stage} type="opportunity" />
                  <span
                    data-testid={`closed-stage-count-${stage}`}
                    className="text-[10px] text-chrome"
                  >
                    {count}
                  </span>
                </div>
                <span className="text-xs text-chrome">
                  {formatValue(totalLow)}-{formatValue(totalHigh)}
                </span>
              </button>
              {isExpanded && (
                <div className="p-3 pt-0">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {sortOpps(opps).map((opp) => (
                      <div
                        key={opp.id}
                        // How tests/e2e/pipeline-closed-window.spec.ts counts
                        // what actually loaded, as opposed to what the row
                        // says the workspace has. The whole point of the
                        // window is that those two numbers differ.
                        data-testid="closed-opportunity-card"
                        onClick={() => setSelectedOpp(opp)}
                        className="bg-black border border-card-border rounded-sm p-3 cursor-pointer hover:border-steel/30 transition-colors"
                      >
                        <h3 className="text-sm text-white truncate">
                          {opp.title}
                        </h3>
                        {opp.company && (
                          <p className="text-[11px] text-chrome truncate">
                            {opp.company}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                  {older > 0 && !showingAllClosed && (
                    <p className="mt-3 text-[11px] text-chrome">
                      Showing the {opps.length} most recent.{" "}
                      <Link
                        href="/app/pipeline?closed=all"
                        className="text-steel underline underline-offset-2"
                      >
                        Load all {count}
                      </Link>{" "}
                      to read back through the older ones.
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Slide-out panel */}
      <SlideOutPanel open={!!selectedOpp} onClose={() => setSelectedOpp(null)}>
        {selectedOpp && (
          <OpportunityQuickPanel
            key={selectedOpp.id}
            opportunity={selectedOpp}
            onStageChange={handleStageChange}
            onClose={() => setSelectedOpp(null)}
          />
        )}
      </SlideOutPanel>

      {toastMessage && (
        <Toast message={toastMessage} onDone={() => setToastMessage(null)} />
      )}
    </>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-card-border bg-black/25 p-3">
      <p className="text-[9px] uppercase tracking-[0.18em] text-muted">
        {label}
      </p>
      <p className="mt-1 font-[family-name:var(--font-heading)] text-lg font-semibold text-white">
        {value}
      </p>
    </div>
  );
}
