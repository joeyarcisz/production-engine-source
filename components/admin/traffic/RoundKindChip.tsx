import type { RoundKind } from "@prisma/client";

/**
 * The single label map for RoundKind. Reused by this chip and by QCPassForm's
 * round picker and checklist heading.
 */
export const ROUND_KIND_LABELS: Record<RoundKind, string> = {
  assembly: "Assembly",
  client_creative: "Client review",
  finish: "Finish",
  release: "Final check",
};

const CLASSES: Record<RoundKind, string> = {
  assembly: "bg-card-border text-chrome",
  client_creative: "bg-[#8a6228]/12 text-[#8a6228]",
  finish: "bg-steel/20 text-steel",
  release: "bg-[#3b654d]/12 text-[#3b654d]",
};

export default function RoundKindChip({ round }: { round: RoundKind }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[round]}`}
    >
      {ROUND_KIND_LABELS[round]}
    </span>
  );
}
