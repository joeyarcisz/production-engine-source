import type { WrapIssueSeverity } from "@prisma/client";

const LABELS: Record<WrapIssueSeverity, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

const CLASSES: Record<WrapIssueSeverity, string> = {
  low: "bg-card-border text-chrome",
  medium: "bg-[#8a6228]/12 text-[#8a6228]",
  high: "bg-red-500/20 text-red-300",
};

export default function WrapIssueSeverityChip({
  severity,
}: {
  severity: WrapIssueSeverity;
}) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[severity]}`}
    >
      {LABELS[severity]}
    </span>
  );
}
