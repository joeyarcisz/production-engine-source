import type { VendorPaymentState } from "@prisma/client";

const LABELS: Record<VendorPaymentState, string> = {
  pending: "Pending",
  scheduled: "Approved",
  paid: "Paid",
  disputed: "Disputed",
  voided: "Voided",
};

const CLASSES: Record<VendorPaymentState, string> = {
  pending: "bg-card-border text-chrome",
  scheduled: "bg-[#8a6228]/12 text-[#8a6228]",
  paid: "bg-steel text-black",
  disputed: "bg-red-500/20 text-red-300",
  voided: "bg-transparent text-muted border border-card-border",
};

export default function VendorPaymentStatusChip({ state }: { state: VendorPaymentState }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[state]}`}
    >
      {LABELS[state]}
    </span>
  );
}
