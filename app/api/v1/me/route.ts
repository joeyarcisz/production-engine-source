import { apiV1Route } from "@/lib/api-v1/route";
import { timestamp } from "@/lib/api-v1/dates";

export const dynamic = "force-dynamic";

/** GET /api/v1/me: the workspace, its time zone, and this token's scopes. */
export const GET = apiV1Route("getMe", async ({ token, timeZone }) => {
  const { principal } = token!;
  return {
    workspace: { id: principal.tenantId, name: principal.tenantName, time_zone: timeZone },
    token: { id: principal.tokenId, name: token!.tokenName, scopes: token!.scopes, expires_at: timestamp(token!.expiresAt) },
  };
});
