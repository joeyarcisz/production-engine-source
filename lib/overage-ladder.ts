import type { OverageLadderStep } from "@prisma/client";

const LADDER_ORDER: OverageLadderStep[] = [
  "early_warning",
  "overage_approval_request",
  "change_order",
  "overrun_notice",
  "wrap_variance_summary",
];

export function canAdvanceLadder(from: OverageLadderStep, to: OverageLadderStep): boolean {
  const fromIdx = LADDER_ORDER.indexOf(from);
  const toIdx = LADDER_ORDER.indexOf(to);
  if (fromIdx === -1 || toIdx === -1) return false;
  return toIdx === fromIdx + 1;
}

export function nextLadderStep(from: OverageLadderStep): OverageLadderStep | null {
  const idx = LADDER_ORDER.indexOf(from);
  if (idx === -1 || idx === LADDER_ORDER.length - 1) return null;
  return LADDER_ORDER[idx + 1];
}

export function ladderPosition(step: OverageLadderStep): number {
  return LADDER_ORDER.indexOf(step);
}

export const ALL_LADDER_STEPS: OverageLadderStep[] = [...LADDER_ORDER];
