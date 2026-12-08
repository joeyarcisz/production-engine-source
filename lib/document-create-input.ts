/**
 * Input contract for POST /api/documents, extracted so the shape can be tested
 * without a server or a database.
 *
 * The bug this file exists to prevent: `crewMemberId` was `.optional()` but not
 * `.nullable()`, while DocumentCreator always sends the key and sends a literal
 * null for every non-crew-invoice template
 * (components/documents/DocumentCreator.tsx:
 * `crewMemberId: isCrewInvoice ? crewMemberId || null : null`). Zod rejected it,
 * so creating ANY document through the real form returned 400. Every sibling
 * optional relation on this schema was already nullable; this one was the
 * outlier. Accepting null is the right side of the fix: null is the honest wire
 * value for "no crew member", and the route already treats it correctly with
 * `if (data.crewMemberId)`.
 */
import { z } from "zod";

export const documentCreateSchema = z.object({
  templateId: z.string().min(1),
  projectId: z.string().min(1).nullable().optional(),
  personId: z.string().min(1).nullable().optional(),
  formData: z.record(z.string(), z.unknown()).nullable().optional(),
  recipientName: z.string().trim().nullable().optional(),
  recipientEmail: z.string().trim().email().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  crewMemberId: z.string().min(1).nullable().optional(),
  /** The roster line a crew deal memo is for; a signed memo books it. */
  projectCrewId: z.string().min(1).nullable().optional(),
});

/** Optional fields the client may legitimately send as an explicit null. */
export const DOCUMENT_CREATE_NULLABLE_FIELDS = [
  "projectId",
  "personId",
  "formData",
  "recipientName",
  "recipientEmail",
  "expiresAt",
  "crewMemberId",
  "projectCrewId",
] as const;

/**
 * Zod's raw message ("Invalid input: expected string, received null") names no
 * field and tells the producer nothing they can act on. Put the field back in
 * the sentence.
 */
export function describeDocumentCreateError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "That document could not be created. Check the form and try again.";
  const field = issue.path.filter((part) => typeof part === "string").join(".");
  if (!field) return `That document could not be created: ${issue.message}`;
  return `That document could not be created: the "${field}" value is not valid (${issue.message}).`;
}
