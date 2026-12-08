import { NextResponse } from "next/server";
import { OAuthError } from "@/lib/oauth/server";

/**
 * The OAuth metadata, registration and token endpoints are called by MCP
 * clients, some of them from a browser on another origin. They read no
 * cookies, so answering any origin is safe.
 */
export const OAUTH_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

export function oauthJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { ...OAUTH_CORS_HEADERS, "Cache-Control": "no-store", Pragma: "no-cache" },
  });
}

export function oauthErrorResponse(error: unknown) {
  if (error instanceof OAuthError) {
    return oauthJson({ error: error.error, error_description: error.description }, error.status);
  }
  throw error;
}

export function oauthPreflight() {
  return new NextResponse(null, { status: 204, headers: OAUTH_CORS_HEADERS });
}

/** The rate-limit guard's 429, with the CORS headers a browser client needs to read it. */
export function withOAuthCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(OAUTH_CORS_HEADERS)) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}

export const OAUTH_BODY_MAX_BYTES = 16 * 1024;

/** The request body as text, or null when it is larger than any real OAuth request. */
export async function readCappedBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > OAUTH_BODY_MAX_BYTES) return null;
  const text = await request.text();
  return text.length > OAUTH_BODY_MAX_BYTES ? null : text;
}

/** Cookie-authenticated consent and disconnect requests must come from this app. */
export function isSameOriginOAuthRequest(request: Request): boolean {
  const target = new URL(request.url);
  // Next can use its bind hostname in request.url. Host is the browser's
  // destination authority; browsers cannot replace it on a cross-site fetch.
  target.host = request.headers.get("host") ?? target.host;
  return request.headers.get("origin") === target.origin &&
    request.headers.get("sec-fetch-site") !== "cross-site";
}
