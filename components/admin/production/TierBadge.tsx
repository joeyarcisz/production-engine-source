"use client";

import { INFLUENCER_TIER_CONFIG } from "@/lib/cast-types";
import { paperChipColor } from "@/lib/paper-chip-colors";

export default function TierBadge({ tier }: { tier: string }) {
  if (tier === "NOT_APPLICABLE") return null;
  const config = INFLUENCER_TIER_CONFIG.find((t) => t.value === tier);
  if (!config) return null;
  const color = paperChipColor(config.color);
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
      style={{ backgroundColor: `${color}20`, color }}
    >
      {config.label}
    </span>
  );
}
