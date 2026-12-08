import { protectedResourceMetadata } from "@/lib/oauth/server";
import { oauthJson, oauthPreflight } from "@/lib/oauth/http";

/**
 * RFC 9728 metadata for the MCP server, served at
 * /.well-known/oauth-protected-resource and .../api/mcp (next.config.ts rewrites).
 */
export const dynamic = "force-dynamic";

export function GET() {
  return oauthJson(protectedResourceMetadata());
}

export const OPTIONS = oauthPreflight;
