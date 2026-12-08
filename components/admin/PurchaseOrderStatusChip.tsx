const LABELS: Record<string, string> = {
  issued: "Issued",
  partially_invoiced: "Partially invoiced",
  fully_invoiced: "Fully invoiced",
  cancelled: "Cancelled",
};

const CLASSES: Record<string, string> = {
  issued: "bg-[#8a6228]/12 text-[#8a6228]",
  partially_invoiced: "bg-[#2f6b7a]/12 text-[#2f6b7a]",
  fully_invoiced: "bg-steel text-black",
  cancelled: "bg-transparent text-muted border border-card-border",
};

export default function stringChip({ status }: { status: string }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
