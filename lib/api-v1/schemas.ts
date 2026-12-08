/**
 * Request and response schemas for /api/v1. Every object is `.strict()`:
 * unknown query parameters are rejected rather than ignored, and a response
 * cannot carry a key its schema does not list (tests/platform/api-v1/leaks
 * checks every body against these). The OpenAPI document and the docs are
 * built from the same schemas through z.toJSONSchema.
 *
 * Each response object carries a `title`, the resource name the docs and the
 * leak test use. Keys are snake_case; enum values are the stored values,
 * never display labels.
 */
import { z } from "zod";
import {
  BackupStatus,
  CallSheetStatus,
  ContactStage,
  CrewBookingStatus,
  DeliverableStatus,
  ProjectLocationStatus,
  ProjectPhase,
  ProjectStatus,
  ReviewNoteAuthor,
  ReviewStatus,
  ScheduleDayHoldStatus,
} from "@prisma/client";
import { V1_SCOPES } from "@/lib/api-v1/scopes";
import { API_SUBSCRIBABLE_EVENTS } from "@/lib/webhook-events";
import { webhookUrlProblem } from "@/lib/webhook-url";
import { linkMetadataProblem } from "@/lib/external-link-metadata";
import { DEFAULT_LIMIT, MAX_LIMIT, decodeCursor } from "@/lib/api-v1/pagination";

/* ------------------------------------------------------------------ */
/* Query parameters                                                    */
/* ------------------------------------------------------------------ */

const limitParam = z
  .string()
  .regex(/^\d+$/, `limit must be a whole number from 1 to ${MAX_LIMIT}.`)
  .transform(Number)
  .pipe(z.number().int().min(1, `limit must be at least 1.`).max(MAX_LIMIT, `limit can be at most ${MAX_LIMIT}.`))
  .optional()
  .meta({ description: `Rows per page, 1 to ${MAX_LIMIT}. Default ${DEFAULT_LIMIT}.` });

const cursorParam = z
  .string()
  .transform((value, ctx) => {
    const position = decodeCursor(value);
    if (!position) {
      ctx.addIssue({ code: "custom", message: "cursor is not a next_cursor this API returned." });
      return z.NEVER;
    }
    return position;
  })
  .optional()
  .meta({ description: "The next_cursor from the previous page. Omit it for the first page." });

const updatedSinceParam = z
  .string()
  .datetime({ offset: true, message: "updated_since must be an ISO 8601 timestamp, e.g. 2026-10-01T00:00:00Z." })
  .transform((value) => new Date(value))
  .optional()
  .meta({ description: "Only rows changed at or after this ISO 8601 instant." });

const pagination = { limit: limitParam, cursor: cursorParam };

export const listQuery = z.object(pagination).strict();
export const listSinceQuery = z.object({ ...pagination, updated_since: updatedSinceParam }).strict();
export const projectListQuery = z
  .object({
    ...pagination,
    status: z.enum(ProjectStatus).optional().meta({ description: "Only projects with this status." }),
    updated_since: updatedSinceParam,
  })
  .strict();
export const deliverableListQuery = z
  .object({
    ...pagination,
    status: z.enum(DeliverableStatus).optional().meta({ description: "Only deliverables with this status." }),
    updated_since: updatedSinceParam,
  })
  .strict();
export const noQuery = z.object({}).strict();

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

const id = z.string().meta({ description: "Production Engine id." });
const instant = z.iso.datetime().meta({ description: "ISO 8601 instant in UTC." });
const day = z.iso.date().meta({ description: "Calendar date, YYYY-MM-DD." });

function list<T extends z.ZodType>(item: T, title: string) {
  return z
    .object({
      data: z.array(item),
      next_cursor: z.string().nullable().meta({ description: "Pass as `cursor` for the next page; null on the last page." }),
    })
    .strict()
    .meta({ title });
}

/* ------------------------------------------------------------------ */
/* Resources                                                           */
/* ------------------------------------------------------------------ */

export const externalLinkSchema = z
  .object({
    id,
    project_id: id,
    deliverable_id: id.nullable(),
    provider: z.string().meta({ description: "Lowercase slug naming the other system, e.g. shade." }),
    external_id: z.string().meta({ description: "The asset's id in the other system." }),
    url: z.string().meta({ description: "https URL of the asset." }),
    label: z.string().nullable(),
    metadata: z.record(z.string(), z.unknown()).nullable().meta({ description: "A JSON object set by whoever created the link." }),
    created_via: z.enum(["app", "api", "partner"]),
    created_at: instant,
    updated_at: instant,
  })
  .strict()
  .meta({ title: "external_link" });

const projectFields = {
  id,
  name: z.string(),
  status: z.enum(ProjectStatus),
  phase: z.enum(ProjectPhase).nullable(),
  client_id: id,
  contact_id: id.nullable(),
  description: z.string().nullable(),
  agency: z.string().nullable(),
  project_type: z.string().nullable(),
  start_date: day.nullable().meta({ description: "First day of the job, YYYY-MM-DD." }),
  end_date: day.nullable().meta({ description: "Last day of the job, YYYY-MM-DD." }),
  created_at: instant,
  updated_at: instant,
};

export const projectSchema = z.object(projectFields).strict().meta({ title: "project" });

export const projectDetailSchema = z
  .object({
    ...projectFields,
    external_links: z.array(externalLinkSchema).meta({ description: "Up to 100 links, newest first. The links list pages through all of them." }),
  })
  .strict()
  .meta({ title: "project" });

const shootDayFields = {
  id,
  project_id: id,
  date: day.meta({ description: "The shoot date in the workspace time zone, YYYY-MM-DD." }),
  label: z.string().nullable(),
  call_time: z.string().meta({ description: "General call, as entered (usually HH:MM), in the workspace time zone." }),
  wrap_time: z.string().nullable(),
  hold_status: z.enum(ScheduleDayHoldStatus),
  time_zone: z.string().meta({ description: "IANA zone the date and times are in." }),
  location: z
    .object({ id: id.nullable(), name: z.string().nullable(), address: z.string().nullable() })
    .strict()
    .meta({ title: "shoot_day_location" }),
  call_sheet: z
    .object({ id, status: z.enum(CallSheetStatus) })
    .strict()
    .nullable()
    .meta({ title: "shoot_day_call_sheet", description: "The day's call sheet, or null before one is made." }),
  created_at: instant,
  updated_at: instant,
};

export const shootDaySchema = z.object(shootDayFields).strict().meta({ title: "shoot_day" });

export const crewCallSchema = z
  .object({ name: z.string(), role: z.string(), call_time: z.string() })
  .strict()
  .meta({ title: "crew_call" });

export const shootDayDetailSchema = z
  .object({
    ...shootDayFields,
    crew_calls: z
      .array(crewCallSchema)
      .nullable()
      .meta({ description: "Crew calls from the day's call sheet. Null when the token lacks crew:read." }),
  })
  .strict()
  .meta({ title: "shoot_day" });

const deliverableFields = {
  id,
  project_id: id,
  title: z.string(),
  description: z.string().nullable(),
  format: z.string().nullable(),
  duration: z.string().nullable(),
  platform: z.string().nullable(),
  status: z.enum(DeliverableStatus),
  due_date: day.nullable(),
  delivered_at: instant.nullable(),
  external_url: z.string().nullable(),
  client_visible: z.boolean(),
  sort_order: z.number().int(),
  created_at: instant,
  updated_at: instant,
};

export const deliverableSchema = z.object(deliverableFields).strict().meta({ title: "deliverable" });

export const deliverableDetailSchema = z
  .object({
    ...deliverableFields,
    latest_version: z
      .object({
        id,
        version_number: z.number().int(),
        kind: z.enum(["upload", "link"]),
        file_name: z.string(),
        decision: z.enum(ReviewStatus),
        created_at: instant,
      })
      .strict()
      .nullable()
      .meta({ title: "latest_version" }),
    open_note_count: z
      .number()
      .int()
      .meta({ description: "Unresolved, client-visible top-level review notes on the latest version." }),
  })
  .strict()
  .meta({ title: "deliverable" });

export const deliverableVersionSchema = z
  .object({
    id,
    deliverable_id: id,
    version_number: z.number().int(),
    kind: z.enum(["upload", "link"]).meta({ description: "upload: a file stored in Production Engine. link: a cut on another site." }),
    file_name: z.string(),
    external_url: z.string().nullable().meta({ description: "The cut's https URL for a link version; null for an upload." }),
    duration_ms: z.number().int().nullable(),
    width: z.number().int().nullable(),
    height: z.number().int().nullable(),
    decision: z.enum(ReviewStatus),
    decided_at: instant.nullable(),
    created_at: instant,
  })
  .strict()
  .meta({ title: "deliverable_version" });

export const reviewNoteSchema = z
  .object({
    id,
    version_id: id,
    parent_id: id.nullable().meta({ description: "The note this one replies to, or null." }),
    body: z.string(),
    time_ms: z.number().int().nullable(),
    end_time_ms: z.number().int().nullable(),
    author_kind: z.enum(ReviewNoteAuthor),
    author_name: z.string(),
    resolved_at: instant.nullable(),
    created_at: instant,
    updated_at: instant,
  })
  .strict()
  .meta({ title: "review_note" });

export const clientSchema = z
  .object({
    id,
    name: z.string(),
    is_default: z.boolean().meta({ description: "True for the workspace's reserved Unassigned client." }),
    created_at: instant,
    updated_at: instant,
  })
  .strict()
  .meta({ title: "client" });

/** Exactly the FR-005 field list. */
export const contactSchema = z
  .object({
    id,
    name: z.string(),
    company: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    role: z.string().nullable(),
    client_id: id.nullable(),
    stage: z.enum(ContactStage),
    created_at: instant,
    updated_at: instant,
  })
  .strict()
  .meta({ title: "contact" });

export const locationSchema = z
  .object({
    id: id.meta({ description: "The project location id." }),
    project_id: id,
    location_id: id.meta({ description: "The workspace location it points at." }),
    name: z.string(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    state: z.string().nullable(),
    zip: z.string().nullable(),
    role: z.string().nullable().meta({ description: "What the location is for on this job, e.g. Main set." }),
    status: z.enum(ProjectLocationStatus),
    created_at: instant,
    updated_at: instant,
  })
  .strict()
  .meta({ title: "location" });

export const crewMemberSchema = z
  .object({
    id,
    name: z.string(),
    role: z.string(),
    booking_status: z.enum(CrewBookingStatus).nullable(),
  })
  .strict()
  .meta({ title: "crew_member" });

export const mediaDriveSchema = z
  .object({
    id,
    project_id: id,
    shoot_day_id: id.nullable(),
    label: z.string(),
    format: z.string(),
    capacity: z.string(),
    camera_source: z.string(),
    backup_status: z.enum(BackupStatus),
    created_at: instant,
    updated_at: instant,
  })
  .strict()
  .meta({ title: "media_drive" });

export const meSchema = z
  .object({
    workspace: z
      .object({ id, name: z.string(), time_zone: z.string().meta({ description: "IANA zone shoot-day dates and call times are read in." }) })
      .strict()
      .meta({ title: "workspace" }),
    token: z
      .object({
        id,
        name: z.string(),
        scopes: z.array(z.enum(V1_SCOPES)),
        expires_at: instant.nullable(),
      })
      .strict()
      .meta({ title: "token" }),
  })
  .strict()
  .meta({ title: "me" });

export const projectListSchema = list(projectSchema, "project_list");
export const shootDayListSchema = list(shootDaySchema, "shoot_day_list");
export const deliverableListSchema = list(deliverableSchema, "deliverable_list");
export const deliverableVersionListSchema = list(deliverableVersionSchema, "deliverable_version_list");
export const reviewNoteListSchema = list(reviewNoteSchema, "review_note_list");
export const clientListSchema = list(clientSchema, "client_list");
export const contactListSchema = list(contactSchema, "contact_list");
export const locationListSchema = list(locationSchema, "location_list");
export const crewMemberListSchema = list(crewMemberSchema, "crew_member_list");
export const mediaDriveListSchema = list(mediaDriveSchema, "media_drive_list");
export const externalLinkListSchema = list(externalLinkSchema, "external_link_list");

export const deletedLinkSchema = z
  .object({ id, deleted: z.literal(true) })
  .strict()
  .meta({ title: "deleted_link" });

/* ------------------------------------------------------------------ */
/* Request bodies (Phase B)                                            */
/* ------------------------------------------------------------------ */

/**
 * The project statuses the app's project forms offer (FR-024, pinned by
 * tests/platform/api-v1/parity-projects.test.ts). `archived` is a retired
 * value kept in the database enum for one migration cycle, so it is not
 * writable.
 */
export const WRITABLE_PROJECT_STATUSES = ["pre_production", "production", "post_production", "wrap", "closed"] as const;

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && Boolean(url.hostname);
  } catch {
    return false;
  }
}

const httpsUrl = z
  .string()
  .trim()
  .max(2000, "A URL can be at most 2000 characters.")
  .refine(isHttpsUrl, "Send an https URL, with no user name or password in it.");

const text = (max: number) => z.string().trim().max(max, `At most ${max} characters.`);
const requiredText = (max: number, field: string) => text(max).min(1, `${field} cannot be empty.`);
const dateInput = z.iso.date("Send a date as YYYY-MM-DD.").meta({ description: "YYYY-MM-DD." });
const refId = z.string().min(1).max(64).meta({ description: "A Production Engine id in this workspace." });

function endNotBeforeStart(body: { start_date?: string | null; end_date?: string | null }, ctx: z.RefinementCtx) {
  if (body.start_date && body.end_date && body.end_date < body.start_date) {
    ctx.addIssue({ code: "custom", path: ["end_date"], message: "end_date cannot be before start_date." });
  }
}

const projectBodyFields = {
  status: z.enum(WRITABLE_PROJECT_STATUSES).meta({ description: "Lifecycle status." }),
  phase: z.enum(ProjectPhase).meta({ description: "Where the job is, from brief to closed. Setting a phase never closes the job; closing happens in Wrap." }),
  description: text(5000).nullable(),
  agency: text(200).nullable(),
  project_type: text(200).nullable(),
  start_date: dateInput.nullable(),
  end_date: dateInput.nullable(),
  client_id: refId.meta({ description: "A client in this workspace. On create, omit it to use the workspace's Unassigned client." }),
  contact_id: refId.nullable().meta({ description: "A client contact in this workspace, or null to clear it." }),
};

const projectBody = z.object({ name: requiredText(200, "name"), ...projectBodyFields }).partial();

export const projectCreateBody = projectBody.required({ name: true }).strict().superRefine(endNotBeforeStart).meta({ title: "project_create" });

export const projectUpdateBody = projectBody.strict().superRefine(endNotBeforeStart).meta({ title: "project_update" });

const deliverableBodyFields = {
  description: text(5000).nullable(),
  format: text(200).nullable(),
  duration: text(100).nullable(),
  platform: text(200).nullable(),
  status: z.enum(DeliverableStatus).meta({ description: "Where the deliverable is. Adding a version moves it to IN_REVIEW on its own." }),
  due_date: dateInput.nullable(),
  external_url: httpsUrl.nullable().meta({ description: "An https link to the deliverable elsewhere." }),
  client_visible: z.boolean().meta({ description: "Whether the client sees it in their portal." }),
};

const deliverableBody = z.object({ title: requiredText(500, "title"), ...deliverableBodyFields }).partial();

export const deliverableCreateBody = deliverableBody.required({ title: true }).strict().meta({ title: "deliverable_create" });

export const deliverableUpdateBody = deliverableBody.strict().meta({ title: "deliverable_update" });

export const versionCreateBody = z
  .object({
    url: httpsUrl.meta({ description: "The cut's https URL: Vimeo, YouTube or another page that can be framed." }),
    file_name: requiredText(255, "file_name").optional().meta({ description: "What to call the cut. Defaults to the URL's host name." }),
  })
  .strict()
  .meta({ title: "version_create" });

const noteTime = z.number().int().min(0).nullable();

export const noteCreateBody = z
  .object({
    body: requiredText(10000, "body"),
    author_kind: z.enum(["TEAM", "CLIENT"]).meta({ description: "TEAM for the production side, CLIENT for the client's reviewers." }),
    author_name: requiredText(200, "author_name"),
    time_ms: noteTime.optional().meta({ description: "Where in the cut the note sits, in milliseconds. Ignored on a link cut, as in the app." }),
    end_time_ms: noteTime.optional().meta({ description: "End of a range, after time_ms." }),
    parent_id: refId.optional().meta({ description: "A top-level, client-visible note on the same version to reply to." }),
  })
  .strict()
  .meta({ title: "note_create" });

const linkMetadata = z
  .record(z.string(), z.unknown())
  .nullable()
  .superRefine((value, ctx) => {
    const problem = linkMetadataProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  })
  .meta({ description: "A JSON object of at most 4 KB. No credentials and no money." });

export const linkCreateBody = z
  .object({
    provider: z
      .string()
      .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "provider is a lowercase slug: letters, digits, _ and -, up to 40 characters.")
      .meta({ description: "Lowercase slug naming your system, e.g. shade." }),
    external_id: requiredText(255, "external_id").meta({ description: "The asset's id in your system." }),
    url: httpsUrl.meta({ description: "https URL of the asset." }),
    label: text(200).nullable().optional(),
    metadata: linkMetadata.optional(),
    deliverable_id: refId.nullable().optional().meta({ description: "A deliverable on the same project, when the link is for one cut." }),
  })
  .strict()
  .meta({ title: "external_link_create" });

export const linkUpdateBody = z
  .object({
    url: httpsUrl.optional(),
    label: text(200).nullable().optional(),
    metadata: linkMetadata.optional(),
    deliverable_id: refId.nullable().optional(),
  })
  .strict()
  .meta({ title: "external_link_update" });

/* ------------------------------------------------------------------ */
/* Webhook endpoints (Phase C)                                         */
/* ------------------------------------------------------------------ */

const subscribableEvent = z.enum(API_SUBSCRIBABLE_EVENTS).meta({
  description: "One of the seven events a token can subscribe to. Money events and the other app-only events cannot be subscribed through the API.",
});

export const webhookEndpointSchema = z
  .object({
    id,
    name: z.string(),
    url: z.string().meta({ description: "The https URL deliveries are posted to." }),
    events: z.array(subscribableEvent),
    enabled: z.boolean().meta({ description: "False while paused. A paused endpoint's queued deliveries are not sent." }),
    failing_since: instant.nullable().meta({ description: "When a delivery last used up all its retries; null once one succeeds." }),
    last_delivered_at: instant.nullable(),
    created_at: instant,
    updated_at: instant,
  })
  .strict()
  .meta({ title: "webhook_endpoint" });

export const webhookEndpointCreatedSchema = webhookEndpointSchema
  .extend({
    secret: z
      .string()
      .optional()
      .meta({
        description:
          "The whsec_ signing secret, returned in this first response only. A replay of the same Idempotency-Key returns the endpoint without it.",
      }),
  })
  .strict()
  .meta({ title: "webhook_endpoint_created" });

export const webhookEndpointListSchema = list(webhookEndpointSchema, "webhook_endpoint_list");

export const deletedWebhookEndpointSchema = z
  .object({ id, deleted: z.literal(true) })
  .strict()
  .meta({ title: "deleted_webhook_endpoint" });

export const webhookTestResultSchema = z
  .object({
    delivered: z.boolean().meta({ description: "True when your server answered 2xx within 10 seconds." }),
    status_code: z.number().int().nullable().meta({ description: "What your server answered, or null when it could not be reached." }),
    error: z.string().nullable(),
  })
  .strict()
  .meta({ title: "webhook_test_result" });

const webhookUrl = httpsUrl.superRefine((value, ctx) => {
  const problem = webhookUrlProblem("webhook", value);
  if (problem) ctx.addIssue({ code: "custom", message: `${problem}.` });
});

const webhookEvents = z
  .array(subscribableEvent)
  .min(1, "Choose at least one event.")
  .max(50)
  .meta({ description: "The events to send. Duplicates are dropped." });

const webhookBody = z.object({
  name: requiredText(120, "name").meta({ description: "What to call the endpoint, shown in Production Engine's settings." }),
  url: webhookUrl.meta({ description: "An https URL on a public address. Redirects are not followed." }),
  events: webhookEvents,
  enabled: z.boolean().meta({ description: "False pauses deliveries; true resumes them." }),
});

export const webhookEndpointCreateBody = webhookBody
  .partial({ enabled: true })
  .strict()
  .meta({ title: "webhook_endpoint_create" });

export const webhookEndpointUpdateBody = webhookBody.partial().strict().meta({ title: "webhook_endpoint_update" });

export type ProjectOut = z.infer<typeof projectSchema>;
export type ExternalLinkOut = z.infer<typeof externalLinkSchema>;
export type ShootDayOut = z.infer<typeof shootDaySchema>;
export type DeliverableOut = z.infer<typeof deliverableSchema>;
export type DeliverableVersionOut = z.infer<typeof deliverableVersionSchema>;
export type ReviewNoteOut = z.infer<typeof reviewNoteSchema>;
export type ClientOut = z.infer<typeof clientSchema>;
export type ContactOut = z.infer<typeof contactSchema>;
export type LocationOut = z.infer<typeof locationSchema>;
export type CrewMemberOut = z.infer<typeof crewMemberSchema>;
export type MediaDriveOut = z.infer<typeof mediaDriveSchema>;
export type WebhookEndpointOut = z.infer<typeof webhookEndpointSchema>;
