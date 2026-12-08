import { RATE_LIMITS, rateLimitGuard } from "@/lib/rate-limit";
import { registerClient } from "@/lib/oauth/server";
import { oauthErrorResponse, oauthJson, oauthPreflight, readCappedBody, withOAuthCors } from "@/lib/oauth/http";

/** RFC 7591 dynamic client registration. Grants nothing until a person approves. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await rateLimitGuard(RATE_LIMITS.oauthRegister);
  if (guard.blocked) return withOAuthCors(guard.response);
  const raw = await readCappedBody(request);
  if (raw === null) return oauthJson({ error: "invalid_client_metadata", error_description: "The request is too large." }, 413);
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  try {
    return oauthJson(await registerClient(body), 201);
  } catch (error) {
    return oauthErrorResponse(error);
  }
}

export const OPTIONS = oauthPreflight;
