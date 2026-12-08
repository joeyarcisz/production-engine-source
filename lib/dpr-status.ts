import type { DPRStatus } from "@prisma/client";

const DPR_ORDER: DPRStatus[] = ["draft", "in_progress", "wrapped"];

const DPR_TRANSITIONS: Record<DPRStatus, DPRStatus[]> = {
  draft: ["in_progress"],
  in_progress: ["wrapped"],
  wrapped: [],
};

export function canTransitionDPR(from: DPRStatus, to: DPRStatus): boolean {
  return DPR_TRANSITIONS[from].includes(to);
}

export function nextDPRStatus(from: DPRStatus): DPRStatus | null {
  const idx = DPR_ORDER.indexOf(from);
  if (idx === -1 || idx === DPR_ORDER.length - 1) return null;
  return DPR_ORDER[idx + 1];
}

export const ALL_DPR_STATUSES: DPRStatus[] = [...DPR_ORDER];
