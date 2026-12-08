import type { WrapIssueStatus } from "@prisma/client";

const LABELS: Record<WrapIssueStatus, string> = {
  open: "Open",
  resolved: "Resolved",
  deferred: "Deferred",
};

const CLASSES: Record<WrapIssueStatus, string> = {
  open: "bg-red-500/20 text-red-300",
  resolved: "bg-[#3b654d]/12 text-[#3b654d]",
  deferred: "bg-[#8a6228]/12 text-[#8a6228]",
};

export default function WrapIssueStatusChip({
  status,
}: {
  status: WrapIssueStatus;
}) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
