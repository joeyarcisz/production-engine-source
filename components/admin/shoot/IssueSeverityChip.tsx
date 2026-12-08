import type { SetIssueSeverity } from "@prisma/client";

const LABELS: Record<SetIssueSeverity, string> = {
  info: "Info",
  warning: "Warning",
  safety_critical: "Safety critical",
};

const CLASSES: Record<SetIssueSeverity, string> = {
  info: "bg-card-border text-chrome",
  warning: "bg-[#8a6228]/12 text-[#8a6228]",
  safety_critical: "bg-red-500/20 text-red-300",
};

export default function IssueSeverityChip({ severity }: { severity: SetIssueSeverity }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[severity]}`}
    >
      {LABELS[severity]}
    </span>
  );
}
