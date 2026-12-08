import type { DeliveryLane } from "@prisma/client";
import { LANE_LABELS } from "@/lib/version-matrix";

export default function DeliveryLaneBadge({ lane }: { lane: DeliveryLane }) {
  return (
    <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap bg-card-border text-chrome">
      {LANE_LABELS[lane]}
    </span>
  );
}
