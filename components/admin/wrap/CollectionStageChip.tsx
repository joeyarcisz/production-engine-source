import type { CollectionStage } from "@prisma/client";

/**
 * Exported because the stage filter on /app/wrap/collections rendered the raw
 * key beside rows that use this chip, so the same page offered a filter
 * reading "AGING_OVER" above a row reading "90+ days". One map, both places.
 */
export const COLLECTION_STAGE_LABELS: Record<CollectionStage, string> = {
  current: "Current",
  aging_30: "30 days",
  aging_60: "60 days",
  aging_90: "90 days",
  aging_over: "90+ days",
  written_off: "Written off",
  paid: "Paid",
};

const CLASSES: Record<CollectionStage, string> = {
  current: "bg-[#3b654d]/12 text-[#3b654d]",
  aging_30: "bg-[#8a6228]/12 text-[#8a6228]",
  aging_60: "bg-[#96522a]/12 text-[#96522a]",
  aging_90: "bg-red-500/20 text-red-300",
  aging_over: "bg-red-500/30 text-red-200",
  written_off: "bg-card-border text-muted",
  paid: "bg-steel text-black",
};

export default function CollectionStageChip({
  stage,
}: {
  stage: CollectionStage;
}) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[stage]}`}
    >
      {COLLECTION_STAGE_LABELS[stage]}
    </span>
  );
}
