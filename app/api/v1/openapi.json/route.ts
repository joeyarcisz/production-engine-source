import { apiV1Route } from "@/lib/api-v1/route";
import { buildOpenApiDocument } from "@/lib/api-v1/openapi";

export const dynamic = "force-dynamic";

/** GET /api/v1/openapi.json: public, no token. Still off with the kill switch. */
export const GET = apiV1Route("getOpenApi", async ({ request }) => buildOpenApiDocument(new URL(request.url).origin));
