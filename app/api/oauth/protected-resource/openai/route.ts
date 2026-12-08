import { protectedResourceMetadata } from "@/lib/oauth/server";
import { oauthJson, oauthPreflight } from "@/lib/oauth/http";

export const dynamic = "force-dynamic";

export function GET() {
  return oauthJson(protectedResourceMetadata(true));
}

export const OPTIONS = oauthPreflight;
