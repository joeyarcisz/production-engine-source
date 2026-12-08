import type { COIStatus } from "@prisma/client";

const LABELS: Record<COIStatus, string> = {
  DRAFT: "Requested",
  REQUESTED: "Requested",
  ISSUED: "Certificate received",
  EXPIRED: "Expired",
  CANCELLED: "Declined",
  requested: "Requested",
  certificate_received: "Certificate received",
  endorsement_pending: "Endorsement pending",
  endorsement_issued: "Endorsement issued",
  declined: "Declined",
};

const CLASSES: Record<COIStatus, string> = {
  DRAFT: "bg-card-border text-chrome",
  REQUESTED: "bg-card-border text-chrome",
  ISSUED: "bg-yellow-500/20 text-yellow-300",
  EXPIRED: "bg-red-500/20 text-red-300",
  CANCELLED: "bg-red-500/20 text-red-300",
  requested: "bg-card-border text-chrome",
  certificate_received: "bg-[#8a6228]/12 text-[#8a6228]",
  endorsement_pending: "bg-[#8a6228]/12 text-[#8a6228]",
  endorsement_issued: "bg-steel text-black",
  declined: "bg-red-500/20 text-red-300",
};

export default function COIStatusChip({ status }: { status: COIStatus }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
