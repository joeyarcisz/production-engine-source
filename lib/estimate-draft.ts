export const NEW_ESTIMATE_DRAFT_STORAGE_KEY = "glm:estimate-builder:new-draft:v1";
export const ESTIMATE_DRAFT_CHANGE_EVENT = "glm-estimate-draft-change";

export function dispatchEstimateDraftChange(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(ESTIMATE_DRAFT_CHANGE_EVENT));
}

type EstimateViewMode = "DETAILED" | "SUMMARY";

export interface EstimateDraftLineItem {
  id?: string;
  catalogItemId?: string | null;
  name: string;
  category: string;
  department: string | null;
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
  sortOrder: number;
  notes: string | null;
  isOwnerLabor?: boolean;
  catalogBaseRate?: number;
  catalogMarkupPercent?: number;
}

export interface EstimateBuilderDraft {
  version: 1;
  updatedAt: string;
  title: string;
  status: string;
  contactId: string | null;
  opportunityId: string | null;
  shootDays: number | "";
  validUntil: string;
  notes: string;
  clientNotes: string;
  viewMode: EstimateViewMode;
  lineItems: EstimateDraftLineItem[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOrEmpty(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function numberOrDefault(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parseLineItem(value: unknown, index: number): EstimateDraftLineItem | null {
  if (!isRecord(value)) return null;
  const name = stringOrEmpty(value.name).trim();
  if (!name) return null;

  const lineItem: EstimateDraftLineItem = {
    name,
    category: stringOrEmpty(value.category) || "CREW",
    department: value.department === null ? null : nullableString(value.department),
    rateType: stringOrEmpty(value.rateType) || "DAY",
    unitRate: numberOrDefault(value.unitRate, 0),
    quantity: numberOrDefault(value.quantity, 1),
    days: numberOrDefault(value.days, 1),
    lineTotal: numberOrDefault(value.lineTotal, 0),
    sortOrder: numberOrDefault(value.sortOrder, index),
    notes: value.notes === null ? null : nullableString(value.notes),
  };

  const id = nullableString(value.id);
  if (id) lineItem.id = id;
  if (value.catalogItemId === null) lineItem.catalogItemId = null;
  else {
    const catalogItemId = nullableString(value.catalogItemId);
    if (catalogItemId) lineItem.catalogItemId = catalogItemId;
  }
  if (typeof value.isOwnerLabor === "boolean") lineItem.isOwnerLabor = value.isOwnerLabor;
  if (typeof value.catalogBaseRate === "number" && Number.isFinite(value.catalogBaseRate)) {
    lineItem.catalogBaseRate = value.catalogBaseRate;
  }
  if (typeof value.catalogMarkupPercent === "number" && Number.isFinite(value.catalogMarkupPercent)) {
    lineItem.catalogMarkupPercent = value.catalogMarkupPercent;
  }

  return lineItem;
}

export function hasMeaningfulEstimateDraft(draft: EstimateBuilderDraft): boolean {
  return Boolean(
    draft.title.trim() ||
      draft.validUntil.trim() ||
      draft.notes.trim() ||
      draft.clientNotes.trim() ||
      draft.contactId ||
      draft.opportunityId ||
      draft.shootDays !== "" ||
      draft.lineItems.length > 0,
  );
}

export function parseEstimateDraft(raw: string | null | undefined): EstimateBuilderDraft | null {
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1) return null;

    const shootDays =
      typeof parsed.shootDays === "number" && Number.isFinite(parsed.shootDays)
        ? parsed.shootDays
        : "";
    const viewMode: EstimateViewMode = parsed.viewMode === "SUMMARY" ? "SUMMARY" : "DETAILED";
    const lineItems = Array.isArray(parsed.lineItems)
      ? parsed.lineItems
          .map((item, index) => parseLineItem(item, index))
          .filter((item): item is EstimateDraftLineItem => item !== null)
      : [];

    const draft: EstimateBuilderDraft = {
      version: 1,
      updatedAt: stringOrEmpty(parsed.updatedAt) || new Date(0).toISOString(),
      title: stringOrEmpty(parsed.title),
      status: stringOrEmpty(parsed.status) || "DRAFT",
      contactId: nullableString(parsed.contactId),
      opportunityId: nullableString(parsed.opportunityId),
      shootDays,
      validUntil: stringOrEmpty(parsed.validUntil),
      notes: stringOrEmpty(parsed.notes),
      clientNotes: stringOrEmpty(parsed.clientNotes),
      viewMode,
      lineItems,
    };

    return hasMeaningfulEstimateDraft(draft) ? draft : null;
  } catch {
    return null;
  }
}
