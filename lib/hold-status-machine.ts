import type { COIStatus, HoldStatus } from "@prisma/client";

const transitions: Record<HoldStatus, readonly HoldStatus[]> = {
  pending: ["confirmed", "released"],
  confirmed: ["released"],
  released: [],
};

export function canTransitionHold(from: HoldStatus, to: HoldStatus): boolean {
  return transitions[from].includes(to);
}

const coiTransitions: Partial<Record<COIStatus, readonly COIStatus[]>> = {
  requested: ["certificate_received", "declined"],
  certificate_received: ["endorsement_pending", "endorsement_issued", "declined"],
  endorsement_pending: ["endorsement_issued", "declined"],
  endorsement_issued: [],
  declined: [],
};

export function canTransitionCOI(from: COIStatus, to: COIStatus): boolean {
  return coiTransitions[from]?.includes(to) ?? false;
}

export function assertValidWindow(startDate: Date, endDate: Date): void {
  if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime())) throw new Error("INVALID_DATE");
  if (endDate <= startDate) throw new Error("INVALID_WINDOW");
}

export function holdConfirmationAction(status: HoldStatus, hasConvertedBooking: boolean): "create" | "return-existing" {
  if (status === "confirmed" && hasConvertedBooking) return "return-existing";
  if (status === "pending" && !hasConvertedBooking) return "create";
  throw new Error("INVALID_CONFIRMATION_STATE");
}
