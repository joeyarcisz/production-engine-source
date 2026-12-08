import type { PayrollCloseoutState } from "@prisma/client";

const LABELS: Record<PayrollCloseoutState, string> = {
  open: "Open",
  timecards_final: "Timecards final",
  payroll_issued: "Payroll issued",
  closed: "Closed",
};

const CLASSES: Record<PayrollCloseoutState, string> = {
  open: "bg-card-border text-chrome",
  timecards_final: "bg-[#8a6228]/12 text-[#8a6228]",
  payroll_issued: "bg-steel/20 text-steel",
  closed: "bg-[#3b654d]/12 text-[#3b654d]",
};

export default function PayrollCloseoutStateChip({
  state,
}: {
  state: PayrollCloseoutState;
}) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[state]}`}
    >
      {LABELS[state]}
    </span>
  );
}
