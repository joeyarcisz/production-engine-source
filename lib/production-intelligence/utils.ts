import type {
  ProjectCommandState,
  ProjectRisk,
  ReadinessStatus,
  Severity,
  SourceRecord,
} from "./types";
import { lineGrandTotal, type LineMathFields } from "@/lib/budget-utils";

export function isoDate(date: Date | null | undefined): string | undefined {
  return date ? date.toISOString().slice(0, 10) : undefined;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function slugId(prefix: string, input: string): string {
  return `${prefix}_${input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80)}`;
}

export function sourceRecord(
  projectId: string,
  type: string,
  label: string,
  id?: string,
  tab?: string,
): SourceRecord {
  const href =
    type === "project"
      ? `/app/production/projects/${projectId}`
      : `/app/production/projects/${projectId}${tab ? `?tab=${tab}` : ""}`;
  return { type, id, label, href };
}

export function scoreStatus(score: number): ReadinessStatus {
  if (score >= 85) return "ready";
  if (score >= 65) return "caution";
  if (score >= 1) return "caution";
  return "unknown";
}

export function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function severityRank(severity: Severity): number {
  return { critical: 4, high: 3, medium: 2, low: 1 }[severity];
}

export function statusOpen(status: string | null | undefined): boolean {
  if (!status) return true;
  const normalized = status.toLowerCase();
  return !["done", "complete", "completed", "closed", "approved", "signed", "confirmed", "delivered", "paid"].includes(
    normalized,
  );
}

export function hasUpcomingShootDate(state: ProjectCommandState): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return [
    ...state.scheduleDays.map((day) => day.date),
    ...state.callSheets.map((sheet) => sheet.shootDate),
  ].some((date) => date.getTime() >= today.getTime());
}

export function isProductionGuidanceActive(state: ProjectCommandState): boolean {
  if (["post", "wrap", "closed"].includes(state.project.phase)) return false;
  return ["awarded", "pre_pro", "shoot"].includes(state.project.phase) || hasUpcomingShootDate(state);
}

export function textHaystack(state: ProjectCommandState): string {
  return [
    state.project.title,
    state.project.projectType,
    state.project.description,
    state.project.notes,
    state.project.deliverableNotes,
    state.project.shootLocation,
    state.safetyPlan?.notes,
    state.safetyPlan?.briefingDocument,
    state.safetyPlan?.insuranceNotes,
    ...state.tasks.flatMap((task) => [task.title, task.description, task.category, task.department]),
    ...state.projectEquipment.flatMap((item) => [item.itemName, item.category, item.notes]),
    ...state.projectCrew.flatMap((crew) => [crew.name, crew.role]),
    ...state.permits.flatMap((permit) => [permit.kind, permit.name, permit.jurisdiction]),
    ...state.insuranceRequests.flatMap((request) => [request.triggerKind, request.description]),
    ...state.deliverables.flatMap((deliverable) => [deliverable.title, deliverable.format]),
    ...state.projectCasts.flatMap((cast) => [
      cast.characterName,
      cast.castMember.name,
      cast.castMember.tags,
      cast.castMember.notes,
    ]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export interface ProductionSignals {
  hasDrone: boolean;
  hasPyro: boolean;
  hasFirearms: boolean;
  hasStunts: boolean;
  hasMinors: boolean;
  hasVehicle: boolean;
  hasWater: boolean;
  hasNight: boolean;
  hasTravel: boolean;
  hasPost: boolean;
  permitRequired: boolean;
  safetyCritical: boolean;
}

export function detectProductionSignals(state: ProjectCommandState): ProductionSignals {
  const text = textHaystack(state);
  const hasDrone = /\bdrone|uas|uav|airspace|aerial\b/.test(text);
  const hasPyro = /\bpyro|pyrotechnic|explosive|fire\s?marshal|flame|fireball\b/.test(text);
  const hasFirearms = /\bfirearm|gun|weapon|blank|atf|ammunition\b/.test(text);
  const hasStunts = /\bstunt|rigging|fall|fight|sfx\b/.test(text);
  const hasMinors = /\bminor|youth|kid|child|children|teen|guardian|parent\b/.test(text);
  const hasVehicle = /\bvehicle|car|truck|motorcycle|road|driver|driving\b/.test(text);
  const hasWater = /\bwater|boat|pool|lake|river|ocean|marine\b/.test(text);
  const hasNight = /\bnight|overnight|after dark|sunset\b/.test(text);
  const hasTravel = /\btravel|flight|hotel|lodging|out of town|out-of-town\b/.test(text);
  const hasPost =
    state.project.phase === "post" ||
    state.project.phase === "wrap" ||
    /\bedit|color|mix|finish|post|deliverable|version|traffic\b/.test(text);
  const permitRequired =
    hasDrone ||
    hasPyro ||
    hasFirearms ||
    hasVehicle ||
    hasWater ||
    state.projectLocations.length > 0 ||
    state.scheduleDays.some((day) => day.locationName || day.locationAddress);

  return {
    hasDrone,
    hasPyro,
    hasFirearms,
    hasStunts,
    hasMinors,
    hasVehicle,
    hasWater,
    hasNight,
    hasTravel,
    hasPost,
    permitRequired,
    safetyCritical: hasDrone || hasPyro || hasFirearms || hasStunts || hasMinors || hasVehicle || hasWater,
  };
}

export function sortRisks(risks: ProjectRisk[]): ProjectRisk[] {
  return [...risks].sort((a, b) => {
    const severityDelta = severityRank(b.severity) - severityRank(a.severity);
    if (severityDelta !== 0) return severityDelta;
    return a.title.localeCompare(b.title);
  });
}

export function budgetLineProjectedCents(line: LineMathFields): number {
  // lineGrandTotal is the canonical per-line total in whole DOLLARS (shared
  // with the Budget tab, EFC, and burn-rate). This function returns CENTS: its
  // name says cents and every consumer here treats the result as cents (they
  // compare against project.budgetHigh * 100 and render value / 100). Returning
  // dollars made the production-intelligence engine fire false budget-conflict
  // risks/decisions and show dollar amounts 100x too small. Convert to cents.
  return lineGrandTotal(line) * 100;
}

export function projectedBudgetCents(state: ProjectCommandState): number | null {
  if (!state.projectBudget) return null;
  return state.projectBudget.lineItems.reduce(
    (sum, line) => sum + budgetLineProjectedCents(line),
    0,
  );
}

export function approvedClientPriceCents(state: ProjectCommandState): number | null {
  if (!state.projectBudget?.contractedBaseCents) return null;
  const approvedChangeOrders = state.changeOrders
    .filter((order) => order.status === "approved")
    .reduce((sum, order) => sum + (order.clientPriceDeltaCents ?? 0), 0);
  return state.projectBudget.contractedBaseCents + approvedChangeOrders;
}

export function incompletePermitCount(state: ProjectCommandState): number {
  return state.permits.filter(
    (permit) =>
      !permit.approvedAt ||
      permit.requirements.some((requirement) => !requirement.completed),
  ).length;
}

export function hasValidCoiForTrigger(
  state: ProjectCommandState,
  trigger: string,
): boolean {
  return state.insuranceRequests.some(
    (request) =>
      request.triggerKind === trigger &&
      request.records.some((record) =>
        ["certificate_received", "endorsement_issued"].includes(record.status),
      ),
  );
}
