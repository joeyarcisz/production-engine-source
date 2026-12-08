import { apiV1Route } from "@/lib/api-v1/route";
import {
  deleteWebhookEndpoint,
  getWebhookEndpoint,
  serializeWebhookEndpoint,
  updateWebhookEndpoint,
} from "@/lib/services/webhook-endpoints";

export const dynamic = "force-dynamic";

/** GET /api/v1/webhook-endpoints/{id}: 404 unless this token created it. */
export const GET = apiV1Route("getWebhookEndpoint", async ({ params, actor }) => {
  return serializeWebhookEndpoint(await getWebhookEndpoint(actor!, params.id));
});

/** PATCH /api/v1/webhook-endpoints/{id}: pause, resume, rename, retarget or resubscribe. */
export const PATCH = apiV1Route("updateWebhookEndpoint", async ({ params, body, actor, hasScope }) => {
  const row = await updateWebhookEndpoint({
    actor: actor!,
    hasScope,
    id: params.id,
    changes: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.url !== undefined ? { url: body.url } : {}),
      ...(body.events !== undefined ? { events: body.events } : {}),
      ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
    },
  });
  return serializeWebhookEndpoint(row);
});

/** DELETE /api/v1/webhook-endpoints/{id}: only the token that created it. */
export const DELETE = apiV1Route("deleteWebhookEndpoint", async ({ params, actor }) => {
  const { id } = await deleteWebhookEndpoint({ actor: actor!, id: params.id });
  return { id, deleted: true as const };
});
