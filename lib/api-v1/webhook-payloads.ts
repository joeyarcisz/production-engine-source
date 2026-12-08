/**
 * The seven webhook events a REST API credential can subscribe to (spec
 * FR-013, FR-022), and the code that queues them.
 *
 * Each event's `data` is the v1 shape of its record, built by the same
 * select and serializer the API's own responses use, so a payload carries
 * no money, no crew paperwork and no private notes (FR-005). The schemas
 * below are the contract, walked by tests/platform/api-v1/leaks.test.ts.
 *
 * Every `emit*` takes the write's own transaction client: the delivery row
 * commits or rolls back with the change it reports. The payload is read only
 * when an endpoint subscribes, so a workspace with no endpoints pays nothing.
 * An app write and an API write run the same emit, from lib/services, the
 * review room code (lib/review-space-server.ts) or the shoot-day writes.
 */
import type { DeliverableStatus } from "@prisma/client";
import { DeliverableStatus as DeliverableStatusEnum } from "@prisma/client";
import { z } from "zod";
import type { prisma } from "@/lib/prisma";
import { getTenant } from "@/lib/tenant-context";
import { FALLBACK_TIME_ZONE } from "@/lib/tenant-timezone";
import { enqueueWebhookEvent } from "@/lib/webhooks";
import type { ApiSubscribableEvent } from "@/lib/webhook-events";
import {
  deliverableSchema,
  deliverableVersionSchema,
  projectSchema,
  reviewNoteSchema,
  shootDaySchema,
} from "@/lib/api-v1/schemas";
import {
  deliverableSelect,
  deliverableVersionSelect,
  projectSelect,
  reviewNoteSelect,
  serializeDeliverable,
  serializeDeliverableVersion,
  serializeProject,
  serializeReviewNote,
  serializeShootDay,
  shootDaySelect,
} from "@/lib/api-v1/serialize";

/** A deliverable, with the status it moved from. */
export const deliverableStatusChangeSchema = deliverableSchema
  .extend({
    previous_status: z.enum(DeliverableStatusEnum).meta({ description: "The status before this change." }),
  })
  .strict()
  .meta({ title: "deliverable_status_change" });

/** What each event sends as `data`. */
export const V1_WEBHOOK_PAYLOADS = {
  project_updated: projectSchema,
  deliverable_created: deliverableSchema,
  deliverable_status_changed: deliverableStatusChangeSchema,
  deliverable_version_created: deliverableVersionSchema,
  review_note_created: reviewNoteSchema,
  schedule_day_created: shootDaySchema,
  schedule_day_updated: shootDaySchema,
} satisfies Record<ApiSubscribableEvent, z.ZodObject>;

/** The client a write runs on: its transaction, or the tenant-scoped client. */
export type WebhookEventDb = Pick<
  typeof prisma,
  "webhookEndpoint" | "webhookDelivery" | "apiToken" | "project" | "deliverable" | "deliverableVersion" | "reviewNote" | "scheduleDay" | "tenantConfig"
>;

export async function emitProjectUpdated(db: WebhookEventDb, projectId: string): Promise<void> {
  await enqueueWebhookEvent(
    "project_updated",
    async () => {
      const row = await db.project.findFirstOrThrow({ where: { id: projectId }, select: projectSelect });
      return { summary: `Project updated: ${row.name}`, data: serializeProject(row) };
    },
    db,
  );
}

export async function emitDeliverableCreated(db: WebhookEventDb, deliverableId: string): Promise<void> {
  await enqueueWebhookEvent(
    "deliverable_created",
    async () => {
      const row = await db.deliverable.findFirstOrThrow({ where: { id: deliverableId }, select: deliverableSelect });
      return { summary: `Deliverable added: ${row.title}`, data: serializeDeliverable(row) };
    },
    db,
  );
}

/** Queues nothing unless the status really moved. */
export async function emitDeliverableStatusChanged(
  db: WebhookEventDb,
  deliverableId: string,
  previous: DeliverableStatus,
  next: DeliverableStatus,
): Promise<void> {
  if (previous === next) return;
  await enqueueWebhookEvent(
    "deliverable_status_changed",
    async () => {
      const row = await db.deliverable.findFirstOrThrow({ where: { id: deliverableId }, select: deliverableSelect });
      if (row.status === previous) return null;
      return {
        summary: `${row.title} moved from ${previous} to ${row.status}`,
        data: { ...serializeDeliverable(row), previous_status: previous },
      };
    },
    db,
  );
}

export async function emitDeliverableVersionCreated(db: WebhookEventDb, versionId: string): Promise<void> {
  await enqueueWebhookEvent(
    "deliverable_version_created",
    async () => {
      const row = await db.deliverableVersion.findFirstOrThrow({
        where: { id: versionId },
        select: { ...deliverableVersionSelect, deliverable: { select: { title: true } } },
      });
      return {
        summary: `Version ${row.versionNumber} of ${row.deliverable.title} is ready for review`,
        data: serializeDeliverableVersion(row),
      };
    },
    db,
  );
}

/** An internal team note is never announced (FR-005). */
export async function emitReviewNoteCreated(db: WebhookEventDb, noteId: string): Promise<void> {
  await enqueueWebhookEvent(
    "review_note_created",
    async () => {
      const row = await db.reviewNote.findFirstOrThrow({
        where: { id: noteId },
        select: {
          ...reviewNoteSelect,
          internal: true,
          deliverableVersion: { select: { versionNumber: true, deliverable: { select: { title: true } } } },
        },
      });
      if (row.internal) return null;
      const on = `${row.deliverableVersion.deliverable.title} v${row.deliverableVersion.versionNumber}`;
      return {
        summary: `${row.authorName} ${row.parentId ? "replied to a review note" : "left a review note"} on ${on}`,
        data: serializeReviewNote(row),
      };
    },
    db,
  );
}

async function workspaceTimeZone(db: WebhookEventDb): Promise<string> {
  const stamped = getTenant()?.timezone;
  if (stamped) return stamped;
  const config = await db.tenantConfig.findFirst({ select: { ianaTimezone: true } });
  return config?.ianaTimezone || FALLBACK_TIME_ZONE;
}

export async function emitScheduleDay(db: WebhookEventDb, event: "schedule_day_created" | "schedule_day_updated", scheduleDayId: string): Promise<void> {
  await enqueueWebhookEvent(
    event,
    async () => {
      const row = await db.scheduleDay.findFirstOrThrow({
        where: { id: scheduleDayId },
        select: { ...shootDaySelect, project: { select: { name: true } } },
      });
      const data = serializeShootDay(row, await workspaceTimeZone(db));
      return {
        summary: `${event === "schedule_day_created" ? "Shoot day added" : "Shoot day changed"} on ${row.project.name}: ${data.date}`,
        data,
      };
    },
    db,
  );
}
