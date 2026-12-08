"use client";

import { DELIVERABLE_STATUS_CONFIG } from "@/lib/cast-types";
import { paperChipColor } from "@/lib/paper-chip-colors";

interface PipelineProps {
  counts: Record<string, number>;
  activeFilter: string | null;
  onFilter: (status: string | null) => void;
}

export default function DeliverableStatusPipeline({ counts, activeFilter, onFilter }: PipelineProps) {
  const statuses = DELIVERABLE_STATUS_CONFIG.filter((s) => (counts[s.value] ?? 0) > 0);
  if (statuses.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      <button
        onClick={() => onFilter(null)}
        className={`px-3 py-1 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full transition-colors ${
          activeFilter === null ? "bg-steel/20 text-steel" : "bg-white/5 text-muted hover:text-white"
        }`}
      >
        All {Object.values(counts).reduce((a, b) => a + b, 0)}
      </button>
      {statuses.map((s) => {
        const color = paperChipColor(s.color);
        return (
        <button
          key={s.value}
          onClick={() => onFilter(activeFilter === s.value ? null : s.value)}
          className="px-3 py-1 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full transition-colors"
          style={{
            backgroundColor: activeFilter === s.value ? `${color}30` : `${color}15`,
            color,
          }}
        >
          {s.label} {counts[s.value]}
        </button>
        );
      })}
    </div>
  );
}
