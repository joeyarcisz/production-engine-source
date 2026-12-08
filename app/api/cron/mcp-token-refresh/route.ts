import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logError } from "@/lib/logger";
import { refreshDueMcpTokens } from "@/lib/mcp-token-refresh";

export const maxDuration = 300;

export async function GET(request: Request) {
  const unauthorized = verifyCronSecret(request);
  if (unauthorized) return unauthorized;
  try {
    return NextResponse.json(await refreshDueMcpTokens());
  } catch (error) {
    logError({ route: "GET /api/cron/mcp-token-refresh" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
