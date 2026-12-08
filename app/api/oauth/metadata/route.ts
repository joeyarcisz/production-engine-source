import { authorizationServerMetadata } from "@/lib/oauth/server";
import { oauthJson, oauthPreflight } from "@/lib/oauth/http";

/** RFC 8414 metadata, served at /.well-known/oauth-authorization-server (next.config.ts rewrite). */
export const dynamic = "force-dynamic";

export function GET() {
  return oauthJson(authorizationServerMetadata());
}

export const OPTIONS = oauthPreflight;
