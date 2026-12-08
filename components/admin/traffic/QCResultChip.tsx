import type { QCResult } from "@prisma/client";

const LABELS: Record<QCResult, string> = {
  pending: "Pending",
  passed: "Passed",
  failed: "Failed",
  waived: "Waived",
};

const CLASSES: Record<QCResult, string> = {
  pending: "bg-card-border text-chrome",
  passed: "bg-[#3b654d]/12 text-[#3b654d]",
  failed: "bg-red-500/20 text-red-300",
  waived: "bg-[#8a6228]/12 text-[#8a6228]",
};

export default function QCResultChip({ result }: { result: QCResult }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[result]}`}
    >
      {LABELS[result]}
    </span>
  );
}
