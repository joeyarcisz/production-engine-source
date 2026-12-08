import type { VendorCommitmentStatus } from "@prisma/client";

const LABELS: Record<VendorCommitmentStatus, string> = {
  proposed: "Proposed",
  booked: "Booked",
  active: "Active",
  fulfilled: "Fulfilled",
  cancelled: "Cancelled",
};

const CLASSES: Record<VendorCommitmentStatus, string> = {
  proposed: "bg-card-border text-chrome",
  booked: "bg-[#8a6228]/12 text-[#8a6228]",
  active: "bg-steel text-black",
  fulfilled: "bg-transparent text-steel border border-steel",
  cancelled: "bg-transparent text-muted border border-card-border",
};

export default function VendorCommitmentStatusChip({
  status,
}: {
  status: VendorCommitmentStatus;
}) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
