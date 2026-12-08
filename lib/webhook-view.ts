/** What the settings list is allowed to see of a webhook destination: never the URL path or the secret. */
export const WEBHOOK_ENDPOINT_SELECT = {
  id: true,
  name: true,
  kind: true,
  urlHost: true,
  events: true,
  enabled: true,
  failingSince: true,
  lastDeliveredAt: true,
  createdAt: true,
  secretEncrypted: true,
  deliveries: {
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, event: true, status: true, attempts: true, lastStatusCode: true, lastError: true, createdAt: true, deliveredAt: true, nextAttemptAt: true },
  },
} as const;

type EndpointRow = {
  id: string;
  name: string;
  kind: string;
  urlHost: string;
  events: string[];
  enabled: boolean;
  failingSince: Date | null;
  lastDeliveredAt: Date | null;
  createdAt: Date;
  secretEncrypted: Uint8Array | null;
  deliveries: Array<{
    id: string;
    event: string;
    status: string;
    attempts: number;
    lastStatusCode: number | null;
    lastError: string | null;
    createdAt: Date;
    deliveredAt: Date | null;
    nextAttemptAt: Date;
  }>;
};

export function webhookEndpointView(row: EndpointRow) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    urlHost: row.urlHost,
    events: row.events,
    enabled: row.enabled,
    signed: row.secretEncrypted != null,
    failingSince: row.failingSince?.toISOString() ?? null,
    lastDeliveredAt: row.lastDeliveredAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    deliveries: row.deliveries.map((delivery) => ({
      id: delivery.id,
      event: delivery.event,
      status: delivery.status,
      attempts: delivery.attempts,
      statusCode: delivery.lastStatusCode,
      error: delivery.lastError,
      createdAt: delivery.createdAt.toISOString(),
      deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
      nextAttemptAt: delivery.nextAttemptAt.toISOString(),
    })),
  };
}

export type WebhookEndpointView = ReturnType<typeof webhookEndpointView>;
