import type { VendorCloseoutState } from "@prisma/client";

const LABELS: Record<VendorCloseoutState, string> = {
  open: "Open",
  reconciled: "Reconciled",
  closed: "Closed",
  reopened: "Reopened",
};

const CLASSES: Record<VendorCloseoutState, string> = {
  open: "bg-card-border text-chrome",
  reconciled: "bg-[#8a6228]/12 text-[#8a6228]",
  closed: "bg-[#3b654d]/12 text-[#3b654d]",
  reopened: "bg-red-500/20 text-red-300",
};

export default function VendorCloseoutStateChip({
  state,
}: {
  state: VendorCloseoutState;
}) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[state]}`}
    >
      {LABELS[state]}
    </span>
  );
}
