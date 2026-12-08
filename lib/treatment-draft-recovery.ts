import type { TreatmentImage, TreatmentSource } from "./treatment-agent-contract";

export interface TreatmentDraftScope {
  tenantId: string;
  userId: string;
  projectId: string;
  treatmentId: string | null;
  baseFingerprint: string | null;
}

export interface TreatmentManualDraft {
  slideId: string;
  slotKey: string;
  slideUpdatedAt: string;
  form: {
    kicker: string;
    heading: string;
    body: string;
    content: Record<string, unknown>;
    backgroundImageUrl: string | null;
    backgroundCropPosition: string;
    overlayDirection: string;
    enabled: boolean;
  };
  metadata: {
    clientName: string;
    partnershipCredit: string;
    directorName: string;
    directorRole: string;
    tagline: string;
  } | null;
  formDirty: boolean;
  metaDirty: boolean;
}

export interface TreatmentDraftSnapshot {
  direction: string;
  revision: string;
  revisionScope: "page" | "deck";
  sources: TreatmentSource[];
  images: TreatmentImage[];
  activeSlot: string;
  detailsOpen: boolean;
  materialsOpen: boolean;
  view: "workspace" | "review" | "versions" | "share";
  showBlankEditor: boolean;
  manualDrafts: Record<string, TreatmentManualDraft>;
}

export interface TreatmentDraftCopy {
  scope: TreatmentDraftScope;
  snapshot: TreatmentDraftSnapshot;
}

export type TreatmentDraftRecovery = { status: "none" } | {
  status: "restored" | "conflict";
  draft: TreatmentDraftCopy;
};

/** One document's private memory. No browser storage or history entries. */
export function createTreatmentDraftStore() {
  const drafts = new Map<string, TreatmentDraftCopy>();
  let owner: string | null = null;
  const enter = (scope: TreatmentDraftScope) => {
    const next = scope.tenantId && scope.userId ? JSON.stringify([scope.tenantId, scope.userId]) : null;
    if (next !== owner) { drafts.clear(); owner = next; }
    return Boolean(next && scope.projectId);
  };
  const key = (scope: TreatmentDraftScope) => JSON.stringify([scope.projectId, scope.treatmentId]);

  return {
    read(scope: TreatmentDraftScope): TreatmentDraftRecovery {
      if (!enter(scope)) return { status: "none" };
      const draft = drafts.get(key(scope));
      return draft ? {
        status: draft.scope.baseFingerprint === scope.baseFingerprint ? "restored" : "conflict",
        draft: structuredClone(draft),
      } : { status: "none" };
    },
    write(scope: TreatmentDraftScope, snapshot: TreatmentDraftSnapshot): boolean {
      if (!enter(scope)) return false;
      const existing = drafts.get(key(scope));
      if (existing && existing.scope.baseFingerprint !== scope.baseFingerprint) return false;
      drafts.set(key(scope), structuredClone({ scope, snapshot }));
      return true;
    },
    clear(scope: TreatmentDraftScope): void {
      if (!enter(scope)) return;
      const existing = drafts.get(key(scope));
      if (existing?.scope.baseFingerprint === scope.baseFingerprint) drafts.delete(key(scope));
    },
  };
}

const browserDrafts = createTreatmentDraftStore();

/** The shared client import remains inert during server rendering. */
export const treatmentDraftStore = {
  read: (scope: TreatmentDraftScope): TreatmentDraftRecovery => typeof window === "undefined" ? { status: "none" } : browserDrafts.read(scope),
  write: (scope: TreatmentDraftScope, snapshot: TreatmentDraftSnapshot): boolean => typeof window !== "undefined" && browserDrafts.write(scope, snapshot),
  clear: (scope: TreatmentDraftScope): void => { if (typeof window !== "undefined") browserDrafts.clear(scope); },
};
