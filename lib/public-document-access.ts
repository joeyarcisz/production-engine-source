type PublicDocumentStatus =
  | "DRAFT"
  | "SENT"
  | "VIEWED"
  | "COMPLETED"
  | "EXPIRED"
  | "CANCELLED"
  | string;

export type PublicDocumentAccessMode = "view" | "sign";

export interface PublicDocumentAccessInput {
  status: PublicDocumentStatus;
  expiresAt?: Date | string | null;
  template: { isExternal?: boolean | null };
}

export type PublicDocumentAccessDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason:
        | "internal-template"
        | "draft"
        | "cancelled"
        | "expired"
        | "not-readable"
        | "not-signable";
    };

const READABLE = new Set(["SENT", "VIEWED", "COMPLETED"]);
const SIGNABLE = new Set(["SENT", "VIEWED"]);

export function isPublicDocumentExpired(
  document: Pick<PublicDocumentAccessInput, "expiresAt" | "status">,
  now = new Date(),
): boolean {
  if (document.status === "EXPIRED") return true;
  if (!document.expiresAt) return false;
  const expiresAt =
    document.expiresAt instanceof Date
      ? document.expiresAt
      : new Date(document.expiresAt);
  return Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() <= now.getTime();
}

export function getPublicDocumentAccess(
  document: PublicDocumentAccessInput,
  mode: PublicDocumentAccessMode,
  now = new Date(),
): PublicDocumentAccessDecision {
  if (!document.template.isExternal) {
    return { allowed: false, reason: "internal-template" };
  }
  if (document.status === "DRAFT") return { allowed: false, reason: "draft" };
  if (document.status === "CANCELLED") {
    return { allowed: false, reason: "cancelled" };
  }
  if (isPublicDocumentExpired(document, now)) {
    return { allowed: false, reason: "expired" };
  }
  const statuses = mode === "view" ? READABLE : SIGNABLE;
  if (statuses.has(document.status)) return { allowed: true };
  return {
    allowed: false,
    reason: mode === "view" ? "not-readable" : "not-signable",
  };
}

export function canOpenPublicDocumentLink(document: PublicDocumentAccessInput): boolean {
  return getPublicDocumentAccess(document, "view").allowed;
}
