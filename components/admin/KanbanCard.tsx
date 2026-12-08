"use client";

import { useDraggable } from "@dnd-kit/core";
import {
  getOpportunityIntelligence,
  type OpportunitySignalTone,
} from "@/lib/opportunity-intelligence";
import { OPPORTUNITY_PRIORITY_LABELS } from "@/lib/crm-types";
import type { CRMOpportunity } from "@/lib/crm-types";

interface KanbanCardProps {
  opportunity: CRMOpportunity;
  onClick: () => void;
  isDragDisabled?: boolean;
}

const PRIORITY_COLORS: Record<string, string> = {
  high: "border-red-500/35 text-red-300",
  "medium-high": "border-amber-500/35 text-amber-300",
  medium: "border-yellow-500/35 text-yellow-200",
  low: "border-chrome/35 text-chrome",
};

const SIGNAL_TEXT: Record<OpportunitySignalTone, string> = {
  strong: "text-green-300",
  steady: "text-steel",
  watch: "text-amber-200",
  weak: "text-red-300",
};

function formatValue(low: number | null, high: number | null): string {
  if (!low && !high) return "";
  const fmt = (n: number) =>
    n >= 1000 ? `$${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}K` : `$${n}`;
  if (low && high) return `${fmt(low)}-${fmt(high)}`;
  return fmt(low || high!);
}

export default function KanbanCard({
  opportunity,
  onClick,
  isDragDisabled,
}: KanbanCardProps) {
  const intelligence = getOpportunityIntelligence(opportunity);
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: opportunity.id,
      data: { opportunity },
      disabled: isDragDisabled,
    });

  const style = transform
    ? {
        transform: `translate(${transform.x}px, ${transform.y}px)`,
        zIndex: 50,
      }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`bg-black border border-card-border rounded-sm p-3 cursor-pointer hover:border-steel/35 transition-colors ${
        isDragging ? "opacity-30" : ""
      }`}
      onClick={onClick}
      {...attributes}
      {...listeners}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-medium leading-snug text-white">
          {opportunity.title}
        </h3>
        {opportunity.priority && (
          <span
            className={`text-[9px] uppercase tracking-widest px-1.5 py-0.5 border rounded-sm shrink-0 ${
              PRIORITY_COLORS[opportunity.priority] ||
              "border-card-border text-chrome"
            }`}
          >
            {OPPORTUNITY_PRIORITY_LABELS[opportunity.priority] ??
              opportunity.priority}
          </span>
        )}
      </div>

      <div className="mt-2 space-y-0.5 text-[11px]">
        {opportunity.company && (
          <p className="truncate text-chrome">{opportunity.company}</p>
        )}
        {opportunity.contact?.name && (
          <p className="truncate text-steel">
            {opportunity.contact.name} /{" "}
            {intelligence.relationshipStrength.label}
          </p>
        )}
      </div>

      <div className="mt-3 space-y-2 border-t border-card-border/70 pt-3">
        <div>
          <p className="text-[9px] uppercase tracking-[0.18em] text-muted">
            Estimate
          </p>
          <p
            className={`mt-0.5 text-[11px] ${SIGNAL_TEXT[intelligence.proposalStatus.tone]}`}
          >
            {intelligence.proposalStatus.label}
          </p>
        </div>
        <div>
          <p className="text-[9px] uppercase tracking-[0.18em] text-muted">
            Next step
          </p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-chrome">
            {intelligence.recommendedMove}
          </p>
        </div>
      </div>

      {(opportunity.estimatedValueLow || opportunity.estimatedValueHigh) && (
        <div className="mt-3 flex items-center justify-end">
          <span className="shrink-0 text-xs text-steel">
            {formatValue(
              opportunity.estimatedValueLow,
              opportunity.estimatedValueHigh,
            )}
          </span>
        </div>
      )}
    </div>
  );
}
