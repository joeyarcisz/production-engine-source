import type { HoldStatus } from "@prisma/client";

const LABELS: Record<HoldStatus, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  released: "Released",
};
const CLASSES: Record<HoldStatus, string> = {
  pending: "bg-[#8a6228]/12 text-[#8a6228]",
  confirmed: "bg-steel text-black",
  released: "bg-card-border text-chrome",
};

export default function HoldStatusChip({ status }: { status: HoldStatus }) {
  return (
    <span
      className={`whitespace-nowrap rounded px-2 py-0.5 text-[10px] uppercase tracking-widest ${CLASSES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
