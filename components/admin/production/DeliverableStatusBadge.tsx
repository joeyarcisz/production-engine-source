"use client";

import { DELIVERABLE_STATUS_CONFIG } from "@/lib/cast-types";
import { paperChipColor } from "@/lib/paper-chip-colors";

export default function DeliverableStatusBadge({ status }: { status: string }) {
  const config = DELIVERABLE_STATUS_CONFIG.find((s) => s.value === status);
  const color = paperChipColor(config?.color ?? "#707070");
  const label = config?.label ?? status;
  return (
    <span
      className="inline-flex items-center px-2.5 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
      style={{ backgroundColor: `${color}20`, color }}
    >
      {label}
    </span>
  );
}
