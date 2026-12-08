/**
 * Outgoing webhooks and Slack notifications.
 *
 * One primitive serves any HTTPS receiver: a signed JSON POST per event. Slack is the
 * same pipeline with a different body, so a Slack incoming-webhook URL is
 * just another endpoint kind.
 *
 * Delivery is an outbox. `enqueueWebhookEvent` writes one WebhookDelivery row
 * per subscribed endpoint, and callers pass their own transaction client so
 * the row commits (or rolls back) with the change it reports. Nothing here
 * makes a network call on the request path; the
 * /api/cron/webhook-deliveries sweep sends due rows and retries failures
 * with backoff.
 */
import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptCredentials, encryptCredentials } from "@/lib/mcp-credentials";
import { logError } from "@/lib/logger";

export { WEBHOOK_EVENTS, WEBHOOK_EVENT_LABELS, type WebhookEvent, type WebhookKind } from "@/lib/webhook-events";
import type { WebhookEvent } from "@/lib/webhook-events";
import { API_EVENT_READ_SCOPE, WEBHOOK_EVENTS, isApiSubscribableEvent } from "@/lib/webhook-events";

export function isWebhookEvent(value: string): value is WebhookEvent {
  return (WEBHOOK_EVENTS as readonly string[]).includes(value);
}

/** Waits after failed attempts 1..7, about 22 hours in all. The eighth failure is final. */
export const RETRY_DELAYS_MS = [
  60_000,
  5 * 60_000,
  15 * 60_000,
  60 * 60_000,
  3 * 60 * 60_000,
  6 * 60 * 60_000,
  12 * 60 * 60_000,
];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
const REQUEST_TIMEOUT_MS = 10_000;
/** A claimed row is invisible to a second sweep for this long, so an overlapping run cannot double-send. */
const CLAIM_LEASE_MS = 5 * 60_000;

// ---------------------------------------------------------------------------
// URL rules (lib/webhook-url.ts, import-free so request schemas can use them)
// ---------------------------------------------------------------------------

export { webhookUrlProblem } from "@/lib/webhook-url";
import { webhookUrlProblem } from "@/lib/webhook-url";
import { PRIVATE_ADDRESS_CODE, webhookTransport } from "@/lib/webhook-transport";

// ---------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------

export function newSigningSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("base64url")}`;
}

export function encryptWebhookUrl(url: string) {
  return encryptCredentials({ extra: { url } });
}

export function encryptSigningSecret(secret: string) {
  return encryptCredentials({ extra: { signingSecret: secret } });
}

function decryptExtra(bytes: Uint8Array, field: "url" | "signingSecret"): string {
  const value = decryptCredentials(bytes).extra?.[field];
  if (!value) throw new Error(`Stored webhook ${field} is missing`);
  return value;
}

/**
 * `PE-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`.
 * A receiver recomputes the HMAC over the exact bytes it received and rejects
 * a timestamp older than a few minutes, which stops replays.
 */
export function signWebhookBody(secret: string, body: string, timestampSeconds: number): string {
  const digest = crypto.createHmac("sha256", secret).update(`${timestampSeconds}.${body}`).digest("hex");
  return `t=${timestampSeconds},v1=${digest}`;
}

export function verifyWebhookSignature(secret: string, body: string, header: string, nowSeconds: number, toleranceSeconds = 300): boolean {
  const parts = Object.fromEntries(header.split(",").map((part) => part.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !parts.v1 || Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const expected = Buffer.from(signWebhookBody(secret, body, t).split("v1=")[1], "hex");
  const given = Buffer.from(parts.v1, "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// ---------------------------------------------------------------------------
// Enqueue
// ---------------------------------------------------------------------------

export type WebhookDb = Pick<typeof prisma, "webhookEndpoint" | "webhookDelivery" | "apiToken">;

export type WebhookEventInput = {
  /** Plain JSON facts about the change, sent as `data`. */
  data: Record<string, unknown>;
  /** One human sentence, used as the Slack message. */
  summary: string;
};

/**
 * Queue `event` for every enabled endpoint of the current tenant that
 * subscribes to it. Pass the caller's transaction client so the queue row
 * shares the change's fate. Returns how many deliveries were queued.
 *
 * `input` may be a function that builds the payload. It runs only when an
 * endpoint subscribes, so a workspace with no endpoints pays for no extra
 * read; it may return null to queue nothing after all.
 */
export async function enqueueWebhookEvent(
  event: WebhookEvent,
  input: WebhookEventInput | (() => Promise<WebhookEventInput | null>),
  db: WebhookDb = prisma,
  now: Date = new Date(),
): Promise<number> {
  const subscribed = await db.webhookEndpoint.findMany({
    where: { enabled: true, events: { has: event } },
    select: { id: true, createdVia: true, createdByCredentialId: true },
  });
  const endpoints = await withLiveCredential(db, subscribed, event, now);
  if (endpoints.length === 0) return 0;
  const built = typeof input === "function" ? await input() : input;
  if (!built) return 0;
  const payload = {
    event,
    occurredAt: now.toISOString(),
    summary: built.summary,
    data: built.data,
  } as Prisma.InputJsonValue;
  await db.webhookDelivery.createMany({
    data: endpoints.map((endpoint) => ({
      endpointId: endpoint.id,
      event,
      payload,
      nextAttemptAt: now,
    })) as Prisma.WebhookDeliveryCreateManyInput[],
  });
  return endpoints.length;
}

/**
 * Drops an endpoint made through the API unless the token that made it is
 * still live (not revoked, not expired) and still holds the read scope for
 * this event. A subscription never outlives the access behind it. Endpoints
 * made in Settings pass untouched. A credential kind with no check here
 * (anything but an API token) is dropped: this fails closed.
 */
async function withLiveCredential<T extends { createdVia: string; createdByCredentialId: string | null }>(
  db: WebhookDb,
  endpoints: T[],
  event: WebhookEvent,
  now: Date,
): Promise<T[]> {
  const viaApi = endpoints.filter((endpoint) => endpoint.createdVia !== "app");
  if (viaApi.length === 0) return endpoints;
  const scope = isApiSubscribableEvent(event) ? API_EVENT_READ_SCOPE[event] : null;
  const ids = [...new Set(viaApi.flatMap((endpoint) => (endpoint.createdVia === "api" && endpoint.createdByCredentialId ? [endpoint.createdByCredentialId] : [])))];
  const tokens = ids.length
    ? await db.apiToken.findMany({ where: { id: { in: ids } }, select: { id: true, revokedAt: true, expiresAt: true, scopes: true } })
    : [];
  const live = new Set(
    tokens
      .filter((token) => !token.revokedAt && (!token.expiresAt || token.expiresAt > now) && scope !== null && token.scopes.includes(scope))
      .map((token) => token.id),
  );
  return endpoints.filter(
    (endpoint) => endpoint.createdVia === "app" || (endpoint.createdVia === "api" && endpoint.createdByCredentialId !== null && live.has(endpoint.createdByCredentialId)),
  );
}

/**
 * For call sites with no transaction of their own that run after the change
 * has committed. A queue failure is logged, never thrown: the producer's
 * action already happened and must not report failure because a notification
 * could not be queued.
 */
export async function enqueueWebhookEventSafely(event: WebhookEvent, input: WebhookEventInput): Promise<void> {
  try {
    await enqueueWebhookEvent(event, input);
  } catch (error) {
    logError({ route: "enqueueWebhookEvent", event }, error);
  }
}

// ---------------------------------------------------------------------------
// Send
// ---------------------------------------------------------------------------

type StoredPayload = { event: string; occurredAt: string; summary: string; data: Record<string, unknown> };

export type SendResult = { ok: true; statusCode: number } | { ok: false; statusCode: number | null; error: string };

export function buildRequest(
  endpoint: { kind: string; secret: string | null },
  deliveryId: string,
  payload: StoredPayload,
  nowSeconds: number,
): { headers: Record<string, string>; body: string } {
  if (endpoint.kind === "slack") {
    return {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: payload.summary }),
    };
  }
  const body = JSON.stringify({ id: deliveryId, ...payload });
  return {
    headers: {
      "content-type": "application/json",
      "user-agent": "ProductionEngine-Webhooks/1",
      "pe-event": payload.event,
      "pe-delivery": deliveryId,
      ...(endpoint.secret ? { "pe-signature": signWebhookBody(endpoint.secret, body, nowSeconds) } : {}),
    },
    body,
  };
}

/**
 * POSTs one delivery. The URL rule is applied again here, so an endpoint
 * saved under an older, looser rule is refused before anything is sent, and
 * the connection goes only to an address checked as public
 * (lib/webhook-transport.ts). `fetchImpl` replaces the network in tests.
 */
export async function sendWebhook(url: string, request: { headers: Record<string, string>; body: string }, fetchImpl?: typeof fetch): Promise<SendResult> {
  const problem = webhookUrlProblem("webhook", url);
  if (problem) return { ok: false, statusCode: null, error: problem };
  try {
    const status = fetchImpl
      ? (
          await fetchImpl(url, {
            method: "POST",
            headers: request.headers,
            body: request.body,
            redirect: "manual",
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          })
        ).status
      : await webhookTransport.post(url, request.headers, request.body, REQUEST_TIMEOUT_MS);
    if (status >= 200 && status < 300) return { ok: true, statusCode: status };
    if (status >= 300 && status < 400) return { ok: false, statusCode: status, error: "The receiver answered with a redirect, which is not followed" };
    return { ok: false, statusCode: status, error: `The receiver answered ${status}` };
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === PRIVATE_ADDRESS_CODE) {
      return { ok: false, statusCode: null, error: "The receiver's name resolves to an address that is not public" };
    }
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { ok: false, statusCode: null, error: timedOut ? "The receiver did not answer within 10 seconds" : "The receiver could not be reached" };
  }
}

/** Decrypt an endpoint's URL and secret for a send. */
export function openEndpoint(endpoint: { kind: string; urlEncrypted: Uint8Array; secretEncrypted: Uint8Array | null }) {
  return {
    kind: endpoint.kind,
    url: decryptExtra(endpoint.urlEncrypted, "url"),
    secret: endpoint.secretEncrypted ? decryptExtra(endpoint.secretEncrypted, "signingSecret") : null,
  };
}

/**
 * Send every due delivery for the current tenant. Each row is claimed first
 * (its nextAttemptAt pushed out by a lease) so two overlapping sweeps never
 * send the same row twice.
 */
export async function deliverDueWebhooks(options: { now?: Date; limit?: number; fetchImpl?: typeof fetch } = {}) {
  const now = options.now ?? new Date();
  const due = await prisma.webhookDelivery.findMany({
    where: { status: "pending", nextAttemptAt: { lte: now } },
    orderBy: { nextAttemptAt: "asc" },
    take: options.limit ?? 50,
    include: { endpoint: { select: { id: true, kind: true, enabled: true, urlEncrypted: true, secretEncrypted: true } } },
  });
  const result = { attempted: 0, delivered: 0, retrying: 0, failed: 0 };
  for (const row of due) {
    const claimed = await prisma.webhookDelivery.updateMany({
      where: { id: row.id, status: "pending", nextAttemptAt: row.nextAttemptAt },
      data: { nextAttemptAt: new Date(now.getTime() + CLAIM_LEASE_MS) },
    });
    if (claimed.count !== 1) continue;
    if (!row.endpoint.enabled) {
      // Disabled after queueing: park it rather than send to a destination the producer switched off.
      await prisma.webhookDelivery.update({ where: { id: row.id }, data: { status: "failed", lastError: "The endpoint was turned off before this was sent" } });
      result.failed += 1;
      continue;
    }
    result.attempted += 1;
    let outcome: SendResult;
    try {
      const endpoint = openEndpoint(row.endpoint);
      outcome = await sendWebhook(endpoint.url, buildRequest(endpoint, row.id, row.payload as StoredPayload, Math.floor(now.getTime() / 1000)), options.fetchImpl);
    } catch (error) {
      logError({ route: "deliverDueWebhooks", deliveryId: row.id }, error);
      outcome = { ok: false, statusCode: null, error: "The endpoint's stored URL could not be read" };
    }
    const attempts = row.attempts + 1;
    if (outcome.ok) {
      await prisma.webhookDelivery.update({ where: { id: row.id }, data: { status: "delivered", attempts, deliveredAt: now, lastStatusCode: outcome.statusCode, lastError: null } });
      await prisma.webhookEndpoint.update({ where: { id: row.endpointId }, data: { lastDeliveredAt: now, failingSince: null } });
      result.delivered += 1;
    } else if (attempts >= MAX_ATTEMPTS) {
      await prisma.webhookDelivery.update({ where: { id: row.id }, data: { status: "failed", attempts, lastStatusCode: outcome.statusCode, lastError: outcome.error } });
      await prisma.webhookEndpoint.updateMany({ where: { id: row.endpointId, failingSince: null }, data: { failingSince: now } });
      result.failed += 1;
    } else {
      await prisma.webhookDelivery.update({
        where: { id: row.id },
        data: { attempts, nextAttemptAt: new Date(now.getTime() + RETRY_DELAYS_MS[attempts - 1]), lastStatusCode: outcome.statusCode, lastError: outcome.error },
      });
      result.retrying += 1;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Message helpers for call sites
// ---------------------------------------------------------------------------

export function formatUsd(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

/** One shape for crew_bill_paid, which two different paths (manual and QuickBooks) can trigger. */
export function crewBillPaidEvent(input: {
  crewInvoiceId: string;
  crewMemberName: string | null;
  amountCents: number;
  projectId: string | null;
  paidAt: Date;
  source: "manual" | "quickbooks";
}): WebhookEventInput {
  const who = input.crewMemberName ?? "A crew member";
  return {
    summary: `${who}'s bill was paid: ${formatUsd(input.amountCents)}${input.source === "quickbooks" ? " (from QuickBooks)" : ""}`,
    data: {
      crewInvoiceId: input.crewInvoiceId,
      crewMemberName: input.crewMemberName,
      amountCents: input.amountCents,
      projectId: input.projectId,
      paidAt: input.paidAt.toISOString(),
      source: input.source,
    },
  };
}

/** One shape for project_created, which six different routes can trigger. */
export function projectCreatedEvent(input: {
  projectId: string;
  name: string;
  clientName: string | null;
  source: "new_project" | "estimate_accepted" | "estimate_converted" | "duplicated" | "brief_promoted" | "approval" | "api";
}): WebhookEventInput {
  return {
    summary: `New project: ${input.name}${input.clientName ? ` for ${input.clientName}` : ""}`,
    data: { projectId: input.projectId, name: input.name, clientName: input.clientName, source: input.source },
  };
}
