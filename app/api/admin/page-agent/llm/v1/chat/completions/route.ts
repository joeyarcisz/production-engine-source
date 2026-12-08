import { NextResponse } from "next/server";

import { logError } from "@/lib/logger";
import {
  isAllowedOpenAiCompatibleBaseUrl,
  proxyPageAgentRequest,
} from "@/lib/page-agent-llm-proxy";
import { requirePlatformOwnerOrApi404 } from "@/lib/platform/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requirePlatformOwnerOrApi404();
    if (auth instanceof NextResponse) return auth;

    if (process.env.PAGE_AGENT_ENABLED !== "1") {
      return NextResponse.json(
        { error: "Page Agent is disabled" },
        { status: 404 },
      );
    }

    const model = process.env.PAGE_AGENT_MODEL?.trim();
    const baseURL = process.env.PAGE_AGENT_LLM_BASE_URL?.trim();
    const apiKey = process.env.PAGE_AGENT_LLM_API_KEY;

    if (!model || !baseURL || !apiKey) {
      return NextResponse.json(
        { error: "Page Agent LLM proxy is not configured" },
        { status: 503 },
      );
    }

    if (!isAllowedOpenAiCompatibleBaseUrl(baseURL)) {
      return NextResponse.json(
        { error: "Page Agent LLM base URL is not allowed" },
        { status: 503 },
      );
    }

    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    return proxyPageAgentRequest({ body, model, baseURL, apiKey });
  } catch (error) {
    logError(
      { route: "POST /api/admin/page-agent/llm/v1/chat/completions" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
