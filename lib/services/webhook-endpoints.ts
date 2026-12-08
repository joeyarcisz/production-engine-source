/**
 * Webhook endpoints made through the REST API (spec US4, FR-014, FR-022,
 * FR-023). The app's settings page keeps its own routes
 * (app/api/admin/integrations/webhooks); both share lib/webhooks.ts for the
 * URL rule, the signing secret, encryption and the send.
 *
 * An API endpoint is marked with the credential that made it. That credential
 * is the only one that can see or change it: every other endpoint, whether
 * made in the app or by another token, is "not found" here. It can subscribe
 * only to API_SUBSCRIBABLE_EVENTS, whose payloads are v1 shapes with no money,
 * and only to those whose record the token can read (API_EVENT_READ_SCOPE).
 *
 * Runs inside the token's tenant scope, through the tenant-scoped client.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import {
  buildRequest,
  encryptSigningSecret,
  encryptWebhookUrl,
  newSigningSecret,
  openEndpoint,
  sendWebhook,
  webhookUrlProblem,
} from "@/lib/webhooks";
import { API_EVENT_READ_SCOPE, isApiSubscribableEvent, type ApiSubscribableEvent } from "@/lib/webhook-events";
import type { V1Scope } from "@/lib/api-v1/scopes";
import { ServiceError, logActorActivity, type WriteActor } from "@/lib/services/common";
import type { WebhookEndpointOut } from "@/lib/api-v1/schemas";

export const apiWebhookEndpointSelect = {
  id: true,
  name: true,
  kind: true,
  urlEncrypted: true,
  events: true,
  enabled: true,
  failingSince: true,
  lastDeliveredAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.WebhookEndpointSelect;

type EndpointRow = Prisma.WebhookEndpointGetPayload<{ select: typeof apiWebhookEndpointSelect }>;

/** The v1 shape. Never the secret: only a create returns that, once. */
export function serializeWebhookEndpoint(row: EndpointRow): WebhookEndpointOut {
  return {
    id: row.id,
    name: row.name,
    url: openEndpoint({ kind: row.kind, urlEncrypted: row.urlEncrypted, secretEncrypted: null }).url,
    events: row.events.filter(isApiSubscribableEvent),
    enabled: row.enabled,
    failing_since: row.failingSince?.toISOString() ?? null,
    last_delivered_at: row.lastDeliveredAt?.toISOString() ?? null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

/** The `where` that limits a credential to the endpoints it made. */
export function ownedBy(actor: WriteActor): Prisma.WebhookEndpointWhereInput {
  return { createdVia: actor.via, createdByCredentialId: actor.credentialId };
}

function checkUrl(url: string): void {
  const problem = webhookUrlProblem("webhook", url);
  if (problem) throw new ServiceError("invalid", 422, `${problem}.`, "url");
}

/** Whether the calling token holds a scope. */
export type HasScope = (scope: V1Scope) => boolean;

function checkEvents(events: string[], hasScope: HasScope): ApiSubscribableEvent[] {
  const unique = [...new Set(events)];
  if (unique.length === 0 || !unique.every(isApiSubscribableEvent)) {
    throw new ServiceError("invalid", 422, "Choose events the API can subscribe to.", "events");
  }
  // Each payload is a record's v1 shape, so each event needs that record's read scope.
  for (const event of unique as ApiSubscribableEvent[]) {
    const scope = API_EVENT_READ_SCOPE[event];
    if (!hasScope(scope)) {
      throw new ServiceError("insufficient_scope", 403, `Subscribing to ${event} needs the ${scope} scope, which this token does not hold.`, scope);
    }
  }
  return unique as ApiSubscribableEvent[];
}

async function findOwned(actor: WriteActor, id: string) {
  const row = await prisma.webhookEndpoint.findFirst({ where: { id, ...ownedBy(actor) }, select: { id: true, name: true } });
  if (!row) throw new ServiceError("not_found", 404, "Not found");
  return row;
}

export async function listWebhookEndpoints(actor: WriteActor, page: { where: Prisma.WebhookEndpointWhereInput; take: number }) {
  return prisma.webhookEndpoint.findMany({
    where: { ...ownedBy(actor), ...page.where },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: page.take,
    select: apiWebhookEndpointSelect,
  });
}

export async function getWebhookEndpoint(actor: WriteActor, id: string): Promise<EndpointRow> {
  const row = await prisma.webhookEndpoint.findFirst({ where: { id, ...ownedBy(actor) }, select: apiWebhookEndpointSelect });
  if (!row) throw new ServiceError("not_found", 404, "Not found");
  return row;
}

export async function createWebhookEndpoint(input: {
  actor: WriteActor;
  hasScope: HasScope;
  name: string;
  url: string;
  events: string[];
  enabled?: boolean;
}): Promise<{ row: EndpointRow; secret: string }> {
  const { actor } = input;
  checkUrl(input.url);
  const events = checkEvents(input.events, input.hasScope);
  const secret = newSigningSecret();
  const row = await prisma.webhookEndpoint.create({
    data: {
      tenantId: requireTenant().tenantId,
      name: input.name,
      kind: "webhook",
      urlEncrypted: encryptWebhookUrl(input.url),
      urlHost: new URL(input.url).host,
      secretEncrypted: encryptSigningSecret(secret),
      events,
      enabled: input.enabled ?? true,
      createdVia: actor.via,
      createdByCredentialId: actor.credentialId,
    },
    select: apiWebhookEndpointSelect,
  });
  await logActorActivity(actor, {
    type: "created",
    description: `Added webhook endpoint "${row.name}"`,
    metadata: { action: "webhook_endpoint_created", webhookEndpointId: row.id, events },
  });
  return { row, secret };
}

export async function updateWebhookEndpoint(input: {
  actor: WriteActor;
  hasScope: HasScope;
  id: string;
  changes: { name?: string; url?: string; events?: string[]; enabled?: boolean };
}): Promise<EndpointRow> {
  const { actor, id, changes } = input;
  await findOwned(actor, id);
  if (changes.url !== undefined) checkUrl(changes.url);
  const events = changes.events !== undefined ? checkEvents(changes.events, input.hasScope) : undefined;
  const row = await prisma.webhookEndpoint.update({
    where: { id },
    data: {
      ...(changes.name !== undefined ? { name: changes.name } : {}),
      ...(changes.url !== undefined ? { urlEncrypted: encryptWebhookUrl(changes.url), urlHost: new URL(changes.url).host } : {}),
      ...(events !== undefined ? { events } : {}),
      // Resuming a failing endpoint starts it with a clean slate, as in the app.
      ...(changes.enabled !== undefined ? { enabled: changes.enabled, ...(changes.enabled ? { failingSince: null } : {}) } : {}),
    },
    select: apiWebhookEndpointSelect,
  });
  await logActorActivity(actor, {
    type: "updated",
    description:
      changes.enabled === false
        ? `Paused webhook endpoint "${row.name}"`
        : changes.enabled === true
          ? `Resumed webhook endpoint "${row.name}"`
          : `Updated webhook endpoint "${row.name}"`,
    metadata: { action: "webhook_endpoint_updated", webhookEndpointId: row.id, fields: Object.keys(changes) },
  });
  return row;
}

export async function deleteWebhookEndpoint(input: { actor: WriteActor; id: string }): Promise<{ id: string }> {
  const existing = await findOwned(input.actor, input.id);
  await prisma.webhookEndpoint.deleteMany({ where: { id: existing.id, ...ownedBy(input.actor) } });
  await logActorActivity(input.actor, {
    type: "updated",
    description: `Deleted webhook endpoint "${existing.name}"`,
    metadata: { action: "webhook_endpoint_deleted", webhookEndpointId: existing.id },
  });
  return { id: existing.id };
}

/**
 * Sends one `test` event now, outside the queue, and reports what the
 * receiver answered, as the app's Send test does. The attempt is recorded
 * with the endpoint's other deliveries.
 */
export async function sendWebhookEndpointTest(input: { actor: WriteActor; id: string }) {
  const row = await prisma.webhookEndpoint.findFirst({
    where: { id: input.id, ...ownedBy(input.actor) },
    select: { id: true, name: true, kind: true, urlEncrypted: true, secretEncrypted: true },
  });
  if (!row) throw new ServiceError("not_found", 404, "Not found");
  const now = new Date();
  const payload = {
    event: "test",
    occurredAt: now.toISOString(),
    summary: `Production Engine test message for "${row.name}". If you can read this, the connection works.`,
    data: {},
  };
  const endpoint = openEndpoint(row);
  const delivery = await prisma.webhookDelivery.create({
    data: { tenantId: requireTenant().tenantId, endpointId: row.id, event: "test", payload, attempts: 1, nextAttemptAt: now },
    select: { id: true },
  });
  const outcome = await sendWebhook(endpoint.url, buildRequest(endpoint, delivery.id, payload, Math.floor(now.getTime() / 1000)));
  await prisma.webhookDelivery.update({
    where: { id: delivery.id },
    data: outcome.ok
      ? { status: "delivered", deliveredAt: now, lastStatusCode: outcome.statusCode }
      : { status: "failed", lastStatusCode: outcome.statusCode, lastError: outcome.error },
  });
  if (outcome.ok) {
    await prisma.webhookEndpoint.update({ where: { id: row.id }, data: { lastDeliveredAt: now, failingSince: null } });
    return { delivered: true, status_code: outcome.statusCode, error: null };
  }
  return { delivered: false, status_code: outcome.statusCode, error: outcome.error };
}
