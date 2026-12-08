import type {
  DocumentCategory,
  DocumentStatus,
  CrewInvoiceStatus,
  PaymentMethod,
} from "@prisma/client";

export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "date"
  | "dateRange"
  | "select"
  | "checkbox"
  | "checkboxGroup"
  | "address"
  | "phone"
  | "email"
  | "currency"
  | "time"
  | "crewSelector"
  | "projectSelector"
  | "lineItems";

// Shape of a single row in a "lineItems" field. Stored as JSON in
// Document.formData.lineItems. The QuickBooks mirror at
// lib/quickbooks-sync.ts:parseClientInvoiceLineItems reads this exact
// shape and routes amount → QB SalesItemLineDetail.Amount.
export interface LineItemEntry {
  description: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

/**
 * Read a stored `lineItems` value into rows, whatever shape it is in.
 *
 * Lives here rather than in the editor that writes it, because three surfaces
 * read it and one of them is a server component: the producer's document page,
 * the editor itself, and the public page the client opens. Importing it from
 * the "use client" editor pulled a client module into a server render.
 *
 * Tolerates the legacy free-text shape, so an old document opens with its data
 * intact rather than empty.
 */
export function coerceLineItemRows(value: unknown): LineItemEntry[] {
  if (Array.isArray(value)) {
    return value
      .filter((r) => r && typeof r === "object")
      .map((r) => {
        const rec = r as Record<string, unknown>;
        const qty = Number(rec.qty ?? rec.quantity ?? 1) || 0;
        const unitPrice = Number(rec.unitPrice ?? rec.rate ?? 0) || 0;
        const amount = Number(rec.amount ?? qty * unitPrice) || 0;
        return {
          description: typeof rec.description === "string" ? rec.description : "",
          qty,
          unitPrice,
          amount,
        };
      });
  }
  if (typeof value === "string" && value.trim()) {
    return parseLegacyLineItemString(value);
  }
  return [];
}

function parseLegacyLineItemString(raw: string): LineItemEntry[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const sepMatch = line.match(/^(.*?)\s*[:-]\s*\$?([\d,.]+)\s*$/);
      const tailMatch = line.match(/^(.+?)\s+\$?([\d,.]+)\s*$/);
      const m = sepMatch ?? tailMatch;
      if (!m) return { description: line, qty: 1, unitPrice: 0, amount: 0 };
      const amount = Number(m[2].replace(/,/g, "")) || 0;
      return { description: m[1].trim(), qty: 1, unitPrice: amount, amount };
    })
    .filter((r) => r.description);
}

export interface FieldDefinition {
  name: string;
  type: FieldType;
  label: string;
  required?: boolean;
  prefilledByAdmin?: boolean;
  /**
   * When true, this text field renders as the searchable People picker in the
   * ADMIN document form (search the People directory, manual typing still
   * allowed). It only ever takes effect on the admin side (isAdmin); the public
   * signer flow always renders a plain input, since external signers must not
   * search internal People and the picker API is admin-only.
   */
  personSearchable?: boolean;
  placeholder?: string;
  helpText?: string;
  options?: { label: string; value: string }[];
  showIf?: { field: string; equals: string | string[] };
  min?: number;
  max?: number;
  defaultValue?: string | number | boolean;
}

export interface SectionDefinition {
  title: string;
  description?: string;
  fields: FieldDefinition[];
}

export interface FieldSchema {
  sections: SectionDefinition[];
}

export interface DocumentTemplateData {
  name: string;
  slug: string;
  category: DocumentCategory;
  description: string;
  requiresSignature: boolean;
  isExternal: boolean;
  fieldSchema: FieldSchema;
}

export interface DocumentWithRelations {
  id: string;
  templateId: string;
  template: {
    id: string;
    name: string;
    slug: string;
    category: DocumentCategory;
    requiresSignature: boolean;
    isExternal: boolean;
    fieldSchema: FieldSchema;
  };
  projectId: string | null;
  project: {
    id: string;
    title: string;
  } | null;
  token: string;
  status: DocumentStatus;
  formData: Record<string, unknown>;
  recipientName: string | null;
  recipientEmail: string | null;
  completedAt: string | null;
  expiresAt: string | null;
  signature: {
    id: string;
    signerName: string;
    signerIP: string;
    userAgent: string;
    agreedAt: string;
  } | null;
  crewInvoice: {
    id: string;
    crewMemberId: string;
    crewMember: {
      id: string;
      name: string;
    };
    paymentMethod: PaymentMethod | null;
    paymentDetails: Record<string, unknown> | null;
    status: CrewInvoiceStatus;
    paidAt: string | null;
    paidNote: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicDocumentData {
  token: string;
  status: DocumentStatus;
  templateName: string;
  templateSlug: string;
  category: DocumentCategory;
  requiresSignature: boolean;
  fieldSchema: FieldSchema;
  formData: Record<string, unknown>;
  projectName: string | null;
  recipientName: string | null;
  expiresAt: string | null;
}

export type { DocumentCategory, DocumentStatus, CrewInvoiceStatus, PaymentMethod };
