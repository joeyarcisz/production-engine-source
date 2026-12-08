import type { VendorQuoteStatus } from "@prisma/client";

const LABELS: Record<VendorQuoteStatus, string> = {
  draft: "Draft",
  open: "Open",
  accepted: "Accepted",
  rejected: "Rejected",
  expired: "Expired",
  converted: "Booked",
};

const CLASSES: Record<VendorQuoteStatus, string> = {
  draft: "bg-card-border text-chrome",
  open: "bg-[#8a6228]/12 text-[#8a6228]",
  accepted: "bg-steel text-black",
  rejected: "bg-red-500/20 text-red-300",
  expired: "bg-transparent text-muted border border-card-border",
  converted: "bg-transparent text-steel border border-steel",
};

export default function VendorQuoteStatusChip({ status }: { status: VendorQuoteStatus }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
