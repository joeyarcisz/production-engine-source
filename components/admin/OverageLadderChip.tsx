import type { OverageLadderStep } from "@prisma/client";

const LABELS: Record<OverageLadderStep, string> = {
  early_warning: "Early Warning",
  overage_approval_request: "Approval Request",
  change_order: "Change Order",
  overrun_notice: "Overrun Notice",
  wrap_variance_summary: "Wrap Variance",
  producer_review: "Producer Review",
  client_notice: "Client Notice",
  client_approval: "Client Approval",
  approved: "Approved",
  rejected: "Rejected",
};

const CLASSES: Record<OverageLadderStep, string> = {
  early_warning: "bg-[#8a6228]/12 text-[#8a6228]",
  overage_approval_request: "bg-steel text-black",
  change_order: "bg-[#2f6b7a]/12 text-[#2f6b7a]",
  overrun_notice: "bg-red-500/20 text-red-300",
  wrap_variance_summary: "bg-card-border text-chrome",
  producer_review: "bg-blue-500/20 text-blue-300",
  client_notice: "bg-yellow-500/20 text-yellow-300",
  client_approval: "bg-steel text-black",
  approved: "bg-green-500/20 text-green-300",
  rejected: "bg-red-500/20 text-red-300",
};

interface Props {
  step: OverageLadderStep;
}

export default function OverageLadderChip({ step }: Props) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[step]}`}
    >
      {LABELS[step]}
    </span>
  );
}
