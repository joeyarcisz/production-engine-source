import type { DPRStatus } from "@prisma/client";

const LABELS: Record<DPRStatus, string> = {
  draft: "Draft",
  in_progress: "In progress",
  wrapped: "Wrapped",
};

const CLASSES: Record<DPRStatus, string> = {
  draft: "bg-card-border text-chrome",
  in_progress: "bg-[#8a6228]/12 text-[#8a6228]",
  wrapped: "bg-steel text-black",
};

export default function DPRStatusChip({ status }: { status: DPRStatus }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
