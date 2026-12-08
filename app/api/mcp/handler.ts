import { NextResponse } from "next/server";
import { authenticateApiToken, looksLikeApiToken } from "@/lib/api-tokens";
import { authenticateOAuthAccessToken, mcpResourceUrl, openaiMcpResourceUrl, protectedResourceMetadataUrl } from "@/lib/oauth/server";
import { logError } from "@/lib/logger";
import { RATE_LIMITS, rateLimitGuardForKey } from "@/lib/rate-limit";
import { withTenant } from "@/lib/tenant-context";
import { handleMcpMessage, JSONRPC } from "@/lib/mcp/protocol";
import { CHATGPT_ACCESS, CHATGPT_INSTRUCTIONS, chatgptTools } from "@/lib/mcp/chatgpt";
import { buildMcpTools, MCP_INSTRUCTIONS } from "@/lib/mcp/tools";

/**
 * Production Engine's MCP server: Streamable HTTP, stateless, JSON responses.
 *
 * These routes authenticate their own bearer tokens. /api/mcp accepts
 * workspace API tokens or OAuth; /api/mcp/openai accepts only OAuth for its
 * dedicated resource. Each route fixes that choice when calling this handler.
 * Every tool runs inside the approving member's tenant scope. The OpenAI
 * audience is always restricted to the production read allowlist.
 *
 * A 401 names the protected-resource metadata (RFC 9728), which is how the
 * Claude app discovers where to send the person to sign in.
 */

const MAX_BODY_BYTES = 256 * 1024;

function unauthorized(message: string, tokenPresented: boolean, openai: boolean) {
  const challenge = [
    'Bearer realm="production-engine"',
    `resource_metadata="${protectedResourceMetadataUrl(openai)}"`,
    ...(tokenPresented ? ['error="invalid_token"'] : []),
  ].join(", ");
  return NextResponse.json(
    { jsonrpc: "2.0", id: null, error: { code: -32001, message } },
    { status: 401, headers: { "WWW-Authenticate": challenge, "Cache-Control": "no-store" } },
  );
}

function rpcError(status: number, code: number, message: string) {
  return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status });
}

export async function handleMcpPost(request: Request, openai = false) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return unauthorized(
      openai
        ? "Connect Production Engine from your assistant and sign in with OAuth."
        : "Connect Production Engine from your assistant and sign in, or send a workspace API token as Authorization: Bearer <token>.",
      false,
      openai,
    );
  }
  const principal = looksLikeApiToken(token)
    ? openai ? null : await authenticateApiToken(token)
    : await authenticateOAuthAccessToken(token, new Date(), openai ? openaiMcpResourceUrl() : mcpResourceUrl());
  if (!principal) {
    return unauthorized(
      "That token is not valid, expired, was revoked, or its owner is no longer a workspace owner or admin.",
      true,
      openai,
    );
  }

  const limited = await rateLimitGuardForKey(`mcp:${principal.tokenId}`, RATE_LIMITS.mcp);
  if (limited.blocked) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: JSONRPC.INVALID_REQUEST, message: "Too many requests from this connection. Wait a minute and try again." },
      },
      { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } },
    );
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return rpcError(413, JSONRPC.INVALID_REQUEST, "Request body is too large.");
  }
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return rpcError(400, JSONRPC.PARSE_ERROR, "Request body is not valid JSON.");
  }

  const response = await withTenant(
    {
      tenantId: principal.tenantId,
      tenantName: principal.tenantName,
      userId: principal.userId,
      role: principal.role,
      writable: false,
    },
    () =>
      handleMcpMessage(message, {
        tools: principal.access === CHATGPT_ACCESS ? chatgptTools(buildMcpTools(principal)) : buildMcpTools(principal),
        instructions: principal.access === CHATGPT_ACCESS ? CHATGPT_INSTRUCTIONS : MCP_INSTRUCTIONS,
        securitySchemes: principal.access === CHATGPT_ACCESS ? [{ type: "oauth2", scopes: ["read"] }] : undefined,
        onToolCrash: (tool, error) =>
          logError({ route: openai ? "POST /api/mcp/openai" : "POST /api/mcp", tool, tenantId: principal.tenantId }, error),
      }),
  );
  if (!response) return new NextResponse(null, { status: 202 });
  return NextResponse.json(response, { headers: { "Cache-Control": "no-store" } });
}
