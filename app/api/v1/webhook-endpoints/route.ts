import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, afterCursor, page } from "@/lib/api-v1/pagination";
import { createWebhookEndpoint, listWebhookEndpoints, serializeWebhookEndpoint } from "@/lib/services/webhook-endpoints";

export const dynamic = "force-dynamic";

/** GET /api/v1/webhook-endpoints: only the endpoints this token created. */
export const GET = apiV1Route("listWebhookEndpoints", async ({ query, actor }) => {
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await listWebhookEndpoints(actor!, { where: afterCursor(query.cursor ?? null), take: limit + 1 });
  return page(rows, limit, serializeWebhookEndpoint);
});

/**
 * POST /api/v1/webhook-endpoints: the signing secret is in this response
 * only. The wrapper stores the reply for Idempotency-Key replays with every
 * `secret` removed (lib/api-v1/idempotency.ts stripSecrets).
 */
export const POST = apiV1Route("createWebhookEndpoint", async ({ body, actor, hasScope }) => {
  const { row, secret } = await createWebhookEndpoint({
    actor: actor!,
    hasScope,
    name: body.name,
    url: body.url,
    events: body.events,
    enabled: body.enabled,
  });
  return { ...serializeWebhookEndpoint(row), secret };
});
