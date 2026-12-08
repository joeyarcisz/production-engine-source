/**
 * Example responses for the REST endpoint reference, one per route in
 * lib/api-v1/registry.ts. They are hand-written for readability, and
 * tests/platform/developer-docs.test.ts parses each one with its route's
 * strict response schema, so an example cannot show a field the API does not
 * return, or miss one it does.
 */
import type { V1RouteId } from "@/lib/api-v1/registry";
import type { ApiSubscribableEvent } from "@/lib/webhook-events";

const project = {
  id: "cmexampleproject01",
  name: "Spring Hero Spot",
  status: "pre_production",
  phase: "pre_pro",
  client_id: "cmexampleclient001",
  contact_id: "cmexamplecontact01",
  description: "Two-day studio shoot for the spring launch.",
  agency: null,
  project_type: "Commercial",
  start_date: "2026-11-02",
  end_date: "2026-11-03",
  created_at: "2026-09-14T15:02:11.000Z",
  updated_at: "2026-09-28T19:40:03.000Z",
};

const link = {
  id: "cmexamplelink00001",
  project_id: project.id,
  deliverable_id: null,
  provider: "shade",
  external_id: "drive_8f2k",
  url: "https://app.shade.inc/example/drive_8f2k",
  label: "Selects drive",
  metadata: { folder: "selects" },
  created_via: "api",
  created_at: "2026-09-20T17:00:00.000Z",
  updated_at: "2026-09-20T17:00:00.000Z",
};

const shootDay = {
  id: "cmexampleshootday1",
  project_id: project.id,
  date: "2026-11-02",
  label: "Day 1",
  call_time: "07:00",
  wrap_time: "19:00",
  hold_status: "confirmed",
  time_zone: "America/Los_Angeles",
  location: { id: "cmexamplelocation1", name: "Eastside Stage", address: "100 Main St, Austin, TX" },
  call_sheet: { id: "cmexamplecallsheet", status: "sent" },
  created_at: "2026-09-15T14:00:00.000Z",
  updated_at: "2026-09-27T21:12:00.000Z",
};

const deliverable = {
  id: "cmexampledeliver01",
  project_id: project.id,
  title: "Hero :30",
  description: null,
  format: "ProRes 422 HQ",
  duration: ":30",
  platform: "Broadcast",
  status: "IN_REVIEW",
  due_date: "2026-12-01",
  delivered_at: null,
  external_url: null,
  client_visible: true,
  sort_order: 0,
  created_at: "2026-09-15T14:05:00.000Z",
  updated_at: "2026-09-29T16:30:00.000Z",
};

const version = {
  id: "cmexampleversion01",
  deliverable_id: deliverable.id,
  version_number: 2,
  kind: "link",
  file_name: "vimeo.com",
  external_url: "https://vimeo.com/123456789",
  duration_ms: null,
  width: null,
  height: null,
  decision: "PENDING",
  decided_at: null,
  created_at: "2026-09-29T16:30:00.000Z",
};

const note = {
  id: "cmexamplenote00001",
  version_id: version.id,
  parent_id: null,
  body: "Hold the logo two frames longer.",
  time_ms: 27400,
  end_time_ms: null,
  author_kind: "CLIENT",
  author_name: "Jordan (Brand)",
  resolved_at: null,
  created_at: "2026-09-29T18:02:00.000Z",
  updated_at: "2026-09-29T18:02:00.000Z",
};

const client = {
  id: "cmexampleclient001",
  name: "Acme Foods",
  is_default: false,
  created_at: "2026-08-01T12:00:00.000Z",
  updated_at: "2026-09-10T12:00:00.000Z",
};

const contact = {
  id: "cmexamplecontact01",
  name: "Jordan Lee",
  company: "Acme Foods",
  email: "jordan@acme.example",
  phone: "512-555-0100",
  role: "Brand manager",
  client_id: client.id,
  stage: "client_account",
  created_at: "2026-08-01T12:00:00.000Z",
  updated_at: "2026-09-10T12:00:00.000Z",
};

const location = {
  id: "cmexampleprojloc01",
  project_id: project.id,
  location_id: "cmexamplelocation1",
  name: "Eastside Stage",
  address: "100 Main St",
  city: "Austin",
  state: "TX",
  zip: "78702",
  role: "Main set",
  status: "CONFIRMED",
  created_at: "2026-09-16T10:00:00.000Z",
  updated_at: "2026-09-20T10:00:00.000Z",
};

const crew = { id: "cmexamplecrew00001", name: "Dana Ruiz", role: "Gaffer", booking_status: "booked" };

const drive = {
  id: "cmexampledrive0001",
  project_id: project.id,
  shoot_day_id: shootDay.id,
  label: "A001",
  format: "SSD",
  capacity: "2TB",
  camera_source: "A camera",
  backup_status: "MIRRORED",
  created_at: "2026-11-02T23:10:00.000Z",
  updated_at: "2026-11-03T01:00:00.000Z",
};

const page = <T,>(row: T) => ({ data: [row], next_cursor: null });

const webhookEndpoint = {
  id: "cmexamplewebhook01",
  name: "Shade review sync",
  url: "https://hooks.shade.example/production-engine",
  events: ["deliverable_status_changed", "deliverable_version_created", "project_updated", "schedule_day_updated"],
  enabled: true,
  failing_since: null,
  last_delivered_at: "2026-09-30T15:36:02.000Z",
  created_at: "2026-09-30T15:00:00.000Z",
  updated_at: "2026-09-30T15:00:00.000Z",
};

export const REST_RESPONSE_EXAMPLES: Record<Exclude<V1RouteId, "getOpenApi">, unknown> = {
  getMe: {
    workspace: { id: "cmexampletenant001", name: "Eastside Pictures", time_zone: "America/Los_Angeles" },
    token: {
      id: "cmexampletoken0001",
      name: "Shade sync",
      scopes: ["projects:read", "schedule:read", "deliverables:read"],
      expires_at: "2027-09-29T00:00:00.000Z",
    },
  },
  listProjects: {
    data: [project],
    next_cursor: "eyJjIjoiMjAyNi0wOS0xNFQxNTowMjoxMS4wMDBaIiwiaSI6ImNtZXhhbXBsZXByb2plY3QwMSJ9",
  },
  getProject: { ...project, external_links: [link] },
  listProjectLinks: page(link),
  listShootDays: page(shootDay),
  getShootDay: {
    ...shootDay,
    crew_calls: [
      { name: "Dana Ruiz", role: "Gaffer", call_time: "06:30" },
      { name: "Sam Ortiz", role: "1st AC", call_time: "06:45" },
    ],
  },
  listDeliverables: page(deliverable),
  getDeliverable: {
    ...deliverable,
    latest_version: {
      id: version.id,
      version_number: 2,
      kind: "link",
      file_name: "vimeo.com",
      decision: "PENDING",
      created_at: version.created_at,
    },
    open_note_count: 3,
  },
  listDeliverableVersions: page(version),
  listVersionNotes: page(note),
  listClients: page(client),
  getClient: client,
  listContacts: page(contact),
  getContact: contact,
  listProjectLocations: page(location),
  listProjectCrew: page(crew),
  listProjectMediaDrives: page(drive),
  createProject: { ...project, id: "cmexampleproject02", name: "Fall Brand Film", status: "pre_production", phase: "brief", contact_id: null, description: null, project_type: null, start_date: "2027-01-12", end_date: "2027-01-14", created_at: "2026-09-30T15:00:00.000Z", updated_at: "2026-09-30T15:00:00.000Z" },
  updateProject: { ...project, phase: "shoot", status: "production", updated_at: "2026-09-30T15:05:00.000Z" },
  createProjectLink: link,
  updateLink: { ...link, label: "Final selects", metadata: { folder: "final" }, updated_at: "2026-09-30T15:10:00.000Z" },
  deleteLink: { id: link.id, deleted: true },
  createDeliverable: { ...deliverable, id: "cmexampledeliver02", title: "Cutdown :15", format: null, duration: ":15", platform: "Social", status: "NOT_STARTED", due_date: "2026-12-05", client_visible: false, sort_order: 1, created_at: "2026-09-30T15:20:00.000Z", updated_at: "2026-09-30T15:20:00.000Z" },
  updateDeliverable: { ...deliverable, status: "APPROVED", updated_at: "2026-09-30T15:25:00.000Z" },
  createDeliverableVersion: { ...version, id: "cmexampleversion02", version_number: 3, file_name: "hero_v3.mov", external_url: "https://vimeo.com/987654321", created_at: "2026-09-30T15:30:00.000Z" },
  createVersionNote: { ...note, id: "cmexamplenote00002", time_ms: null, body: "Music swell lands late in the last shot.", created_at: "2026-09-30T15:35:00.000Z", updated_at: "2026-09-30T15:35:00.000Z" },
  listWebhookEndpoints: { data: [webhookEndpoint], next_cursor: null },
  createWebhookEndpoint: { ...webhookEndpoint, last_delivered_at: null, secret: "whsec_example_2c1f0b7e9a4d4f7c8e6b1a3d" },
  getWebhookEndpoint: webhookEndpoint,
  updateWebhookEndpoint: { ...webhookEndpoint, enabled: false, updated_at: "2026-09-30T16:10:00.000Z" },
  deleteWebhookEndpoint: { id: webhookEndpoint.id, deleted: true },
  testWebhookEndpoint: { delivered: true, status_code: 200, error: null },
};

/**
 * Example request bodies for the write routes. The docs test parses each one
 * with its route's strict body schema.
 */
export const REST_REQUEST_EXAMPLES: Partial<Record<V1RouteId, Record<string, unknown>>> = {
  createProject: { name: "Fall Brand Film", phase: "brief", client_id: project.client_id, start_date: "2027-01-12", end_date: "2027-01-14" },
  updateProject: { phase: "shoot", status: "production" },
  createProjectLink: {
    provider: "shade",
    external_id: "drive_8f2k",
    url: "https://app.shade.inc/example/drive_8f2k",
    label: "Selects drive",
    metadata: { folder: "selects" },
  },
  updateLink: { label: "Final selects", metadata: { folder: "final" } },
  createDeliverable: { title: "Cutdown :15", duration: ":15", platform: "Social", due_date: "2026-12-05" },
  updateDeliverable: { status: "APPROVED" },
  createDeliverableVersion: { url: "https://vimeo.com/987654321", file_name: "hero_v3.mov" },
  createVersionNote: { body: "Music swell lands late in the last shot.", author_kind: "CLIENT", author_name: "Jordan (Brand)" },
  createWebhookEndpoint: { name: webhookEndpoint.name, url: webhookEndpoint.url, events: webhookEndpoint.events },
  updateWebhookEndpoint: { enabled: false },
};

/** The id each `{id}` in an example request stands for. */
export const EXAMPLE_PATH_IDS: Record<string, string> = {
  projects: project.id,
  "shoot-days": shootDay.id,
  deliverables: deliverable.id,
  versions: version.id,
  clients: client.id,
  contacts: contact.id,
  links: link.id,
  "webhook-endpoints": webhookEndpoint.id,
};

/**
 * One example delivery `data` per REST event, shown on /developers/webhooks.
 * The docs test parses each with lib/api-v1/webhook-payloads.ts, the schema
 * the real payload is checked against.
 */
export const WEBHOOK_DATA_EXAMPLES: Record<ApiSubscribableEvent, Record<string, unknown>> = {
  project_updated: { ...project, phase: "shoot" },
  deliverable_created: { ...deliverable, id: "cmexampledeliver02", title: "Cutdown :15", status: "NOT_STARTED", sort_order: 1 },
  deliverable_status_changed: { ...deliverable, status: "APPROVED", previous_status: "IN_REVIEW" },
  deliverable_version_created: version,
  review_note_created: note,
  schedule_day_created: { ...shootDay, id: "cmexampleshootday2", date: "2026-11-03", label: "Day 2", hold_status: "first_hold", call_sheet: null },
  schedule_day_updated: { ...shootDay, call_time: "06:30" },
};

/** The summary line each example delivery carries. */
export const WEBHOOK_SUMMARY_EXAMPLES: Record<ApiSubscribableEvent, string> = {
  project_updated: "Project updated: Spring Hero Spot",
  deliverable_created: "Deliverable added: Cutdown :15",
  deliverable_status_changed: "Hero :30 moved from IN_REVIEW to APPROVED",
  deliverable_version_created: "Version 2 of Hero :30 is ready for review",
  review_note_created: "Jordan (Brand) left a review note on Hero :30 v2",
  schedule_day_created: "Shoot day added on Spring Hero Spot: 2026-11-03",
  schedule_day_updated: "Shoot day changed on Spring Hero Spot: 2026-11-02",
};
