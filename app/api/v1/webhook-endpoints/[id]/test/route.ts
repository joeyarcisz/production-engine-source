import { apiV1Route } from "@/lib/api-v1/route";
import { sendWebhookEndpointTest } from "@/lib/services/webhook-endpoints";

export const dynamic = "force-dynamic";

/** POST /api/v1/webhook-endpoints/{id}/test: one signed `test` event, sent now (FR-023). */
export const POST = apiV1Route("testWebhookEndpoint", async ({ params, actor }) => {
  return sendWebhookEndpointTest({ actor: actor!, id: params.id });
});
