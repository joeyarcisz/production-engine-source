import type { RightsState } from "@prisma/client";

/**
 * The single label map for RightsState. Reused by this chip and by the
 * VersionVariantForm rights dropdown so the two never drift.
 */
export const RIGHTS_STATE_LABELS: Record<RightsState, string> = {
  internal: "Internal only",
  finish_safe: "Edit only",
  release_safe: "Cleared to release",
  expired: "Expired",
};

const CLASSES: Record<RightsState, string> = {
  internal: "bg-card-border text-chrome",
  finish_safe: "bg-[#8a6228]/12 text-[#8a6228]",
  release_safe: "bg-[#3b654d]/12 text-[#3b654d]",
  expired: "bg-red-500/20 text-red-300",
};

export default function RightsStateChip({ state }: { state: RightsState }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[state]}`}
    >
      {RIGHTS_STATE_LABELS[state]}
    </span>
  );
}
