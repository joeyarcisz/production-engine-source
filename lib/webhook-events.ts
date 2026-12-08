/** Browser-safe half of lib/webhooks.ts: the event names and their labels. */
import type { V1Scope } from "@/lib/api-v1/scopes";

export const WEBHOOK_EVENTS = [
  "client_invoice_paid",
  "crew_bill_paid",
  "estimate_accepted",
  "project_created",
  "call_sheet_sent",
  "bank_deposit_received",
  "bank_low_balance",
  "bank_connection_needs_attention",
  "project_updated",
  "deliverable_created",
  "deliverable_status_changed",
  "deliverable_version_created",
  "review_note_created",
  "schedule_day_created",
  "schedule_day_updated",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/**
 * The events a REST API credential can subscribe to (spec FR-022). Each one's
 * `data` is the v1 shape of its record (lib/api-v1/webhook-payloads.ts), so
 * it carries no money and nothing the API would not return. Every other
 * event stays UI-only; adding one here needs its payload rebuilt on the v1
 * serializer first.
 */
export const API_SUBSCRIBABLE_EVENTS = [
  "project_updated",
  "deliverable_created",
  "deliverable_status_changed",
  "deliverable_version_created",
  "review_note_created",
  "schedule_day_created",
  "schedule_day_updated",
] as const satisfies readonly WebhookEvent[];
export type ApiSubscribableEvent = (typeof API_SUBSCRIBABLE_EVENTS)[number];

export function isApiSubscribableEvent(value: string): value is ApiSubscribableEvent {
  return (API_SUBSCRIBABLE_EVENTS as readonly string[]).includes(value);
}

/**
 * The read scope each event's payload needs: a webhook sends a token nothing
 * a GET would refuse it. Checked when an API endpoint subscribes and again
 * each time an event is queued (lib/webhooks.ts).
 */
export const API_EVENT_READ_SCOPE = {
  project_updated: "projects:read",
  deliverable_created: "deliverables:read",
  deliverable_status_changed: "deliverables:read",
  deliverable_version_created: "deliverables:read",
  review_note_created: "deliverables:read",
  schedule_day_created: "schedule:read",
  schedule_day_updated: "schedule:read",
} as const satisfies Record<ApiSubscribableEvent, V1Scope>;

/** Settings-page labels. Typed against the event list so a new event is a build error until it is named. */
export const WEBHOOK_EVENT_LABELS: Record<WebhookEvent, string> = {
  client_invoice_paid: "Client invoice paid",
  crew_bill_paid: "Crew bill paid",
  estimate_accepted: "Estimate accepted",
  project_created: "Project created",
  call_sheet_sent: "Call sheet sent",
  bank_deposit_received: "Large bank deposit received",
  bank_low_balance: "Bank balance below your warning level",
  bank_connection_needs_attention: "Bank connection needs attention",
  project_updated: "Project updated",
  deliverable_created: "Deliverable added",
  deliverable_status_changed: "Deliverable status changed",
  deliverable_version_created: "New cut posted for review",
  review_note_created: "Review note added",
  schedule_day_created: "Shoot day added",
  schedule_day_updated: "Shoot day changed",
};

export type WebhookKind = "webhook" | "slack";
