"use client";

import { useDroppable } from "@dnd-kit/core";
import StageTag from "./StageTag";
import { getOpportunityStageDisplay } from "@/lib/opportunity-intelligence";

interface KanbanColumnProps {
  stage: string;
  count: number;
  totalLow: number;
  totalHigh: number;
  children: React.ReactNode;
}

const STAGE_GUIDANCE: Record<string, string> = {
  lead: "New inquiry.",
  qualification: "Working out if it's a real job.",
  proposal: "Budget and scope going out.",
  negotiation: "Working out the number.",
  waiting_client_feedback: "Ball's in their court.",
  nurture_reactivation: "Not now. Check back.",
  won: "Won it.",
  lost: "Didn't get it.",
  deferred: "Paused by the client.",
};

function formatValue(n: number): string {
  if (n === 0) return "$0";
  if (n >= 1000) return `$${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}K`;
  return `$${n}`;
}

export default function KanbanColumn({
  stage,
  count,
  totalLow,
  totalHigh,
  children,
}: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: `column-${stage}`,
    data: { stage },
  });

  return (
    <div
      ref={setNodeRef}
      className={`flex min-w-[300px] max-w-[340px] shrink-0 flex-col rounded-sm border transition-colors ${
        isOver
          ? "border-steel/50 bg-steel/5"
          : "border-card-border bg-card/40"
      }`}
    >
      {/* Column header */}
      <div className="p-3 border-b border-card-border">
        <div className="flex items-center justify-between gap-3 mb-1.5">
          <StageTag stage={stage} type="opportunity" />
          <span className="text-[10px] text-chrome">{count}</span>
        </div>
        <p className="min-h-[32px] text-[10px] leading-relaxed text-muted">
          {STAGE_GUIDANCE[stage] ?? getOpportunityStageDisplay(stage)}
        </p>
        {(totalLow > 0 || totalHigh > 0) && (
          <p className="mt-2 text-[10px] uppercase tracking-[0.16em] text-chrome">
            {formatValue(totalLow)}-{formatValue(totalHigh)}
          </p>
        )}
      </div>

      {/* Cards */}
      <div className="flex-1 p-2 space-y-2 overflow-y-auto max-h-[calc(100vh-280px)] min-h-[80px]">
        {children}
      </div>
    </div>
  );
}
