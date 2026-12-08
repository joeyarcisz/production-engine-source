export type DocumentStatus = "DRAFT" | "SENT" | "VIEWED" | "COMPLETED" | "EXPIRED" | "CANCELLED";

export interface DocumentField {
  name: string;
  label: string;
  type: string;
  required?: boolean;
  prefilledByAdmin?: boolean;
  placeholder?: string;
  helpText?: string;
  options?: Array<string | { label: string; value: string }>;
}

export interface DocumentFieldSection {
  title: string;
  description?: string;
  fields: DocumentField[];
}

export interface DocumentFieldSchema {
  sections: DocumentFieldSection[];
}

export interface DocumentTemplate {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  requiresSignature: boolean;
  isExternal: boolean;
  fieldSchema: DocumentFieldSchema;
  defaultValues?: Record<string, unknown> | null;
}

export interface DocumentRecord {
  id: string;
  token: string;
  status: DocumentStatus;
  formData?: Record<string, unknown>;
  recipientName: string | null;
  recipientEmail: string | null;
  lastEmailSentAt: string | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string | null;
  template: DocumentTemplate;
  project: { id: string; name?: string; title?: string } | null;
  person?: { id: string; displayName: string; primaryEmail: string | null } | null;
  signatures?: Array<{ id: string; signerName: string; agreedAt: string }>;
}

export function projectLabel(project: DocumentRecord["project"]): string {
  return project?.name ?? project?.title ?? "Standalone";
}

export async function apiError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: string } | null;
  return body?.error || fallback;
}
