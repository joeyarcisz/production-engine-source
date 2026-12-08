import type { VersionStatus } from "@prisma/client";

import { VERSION_STATUS_LABELS } from "@/lib/version-matrix";

export { VERSION_STATUS_LABELS };

const CLASSES: Record<VersionStatus, string> = {
  wip: "bg-card-border text-chrome",
  review: "bg-[#8a6228]/12 text-[#8a6228]",
  finishsafe: "bg-steel/20 text-steel",
  releasesafe: "bg-[#3b654d]/12 text-[#3b654d]",
  delivered: "bg-steel text-black",
};

export default function VersionStatusChip({ status }: { status: VersionStatus }) {
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${CLASSES[status]}`}
    >
      {VERSION_STATUS_LABELS[status]}
    </span>
  );
}
