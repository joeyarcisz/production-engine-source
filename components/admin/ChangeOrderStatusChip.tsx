import type { ChangeOrderStatus } from "@prisma/client";

const labels: Record<ChangeOrderStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

const classes: Record<ChangeOrderStatus, string> = {
  draft: "bg-card-border text-chrome",
  submitted: "bg-[#8a6228]/12 text-[#8a6228]",
  approved: "bg-steel text-black",
  rejected: "bg-red-500/20 text-red-300",
  cancelled: "border border-card-border bg-transparent text-muted",
};

export default function ChangeOrderStatusChip({
  status,
}: {
  status: ChangeOrderStatus;
}) {
  return (
    <span
      className={`whitespace-nowrap rounded px-2 py-0.5 text-[10px] uppercase tracking-widest ${classes[status]}`}
    >
      {labels[status]}
    </span>
  );
}
