import { createHash } from "node:crypto";
import { CHATGPT_CLIENT_ID } from "@/lib/mcp/chatgpt";
import { RATE_LIMITS, rateLimitGuardForKey } from "@/lib/rate-limit";
import { exchangeAuthorizationCode, OAuthError, refreshAccessToken } from "@/lib/oauth/server";
import { oauthErrorResponse, oauthJson, oauthPreflight, readCappedBody, withOAuthCors } from "@/lib/oauth/http";

/** OAuth token endpoint: authorization_code (with PKCE) and refresh_token grants. */
export const dynamic = "force-dynamic";

function readForm(raw: string, type: string): URLSearchParams {
  if (type.includes("application/json")) {
    let body: Record<string, unknown> | null = null;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      body = null;
    }
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(body ?? {})) {
      if (typeof value === "string") params.set(key, value);
    }
    return params;
  }
  return new URLSearchParams(raw);
}

export async function POST(request: Request) {
  const raw = await readCappedBody(request);
  if (raw === null) return oauthJson({ error: "invalid_request", error_description: "The request is too large." }, 413);
  const form = readForm(raw, request.headers.get("content-type") ?? "");
  if ([...form.keys()].some((key) => form.getAll(key).length !== 1)) {
    return oauthJson({ error: "invalid_request", error_description: "Do not repeat request parameters." }, 400);
  }
  if (form.has("scope") && form.get("scope") !== "read") {
    return oauthJson({ error: "invalid_scope", error_description: "Only read access is supported." }, 400);
  }
  // Dynamic clients keep their own quota. A fixed ChatGPT client is shared,
  // so partition its quota by the hashed credential instead of all workspaces.
  const clientId = form.get("client_id") ?? "";
  const credential = clientId === CHATGPT_CLIENT_ID ? form.get("code") ?? form.get("refresh_token") ?? "" : "";
  const clientKey = createHash("sha256").update(`oauth-token:${clientId}:${credential}`).digest("hex");
  const guard = await rateLimitGuardForKey(clientKey, RATE_LIMITS.oauthToken);
  if (guard.blocked) return withOAuthCors(guard.response);
  try {
    const grantType = form.get("grant_type");
    if (grantType === "authorization_code") {
      return oauthJson(
        await exchangeAuthorizationCode({
          code: form.get("code"),
          clientId: form.get("client_id"),
          redirectUri: form.get("redirect_uri"),
          codeVerifier: form.get("code_verifier"),
          resource: form.get("resource"),
        }),
      );
    }
    if (grantType === "refresh_token") {
      return oauthJson(
        await refreshAccessToken({ refreshToken: form.get("refresh_token"), clientId: form.get("client_id"), resource: form.get("resource") }),
      );
    }
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  } catch (error) {
    return oauthErrorResponse(error);
  }
}

export const OPTIONS = oauthPreflight;
