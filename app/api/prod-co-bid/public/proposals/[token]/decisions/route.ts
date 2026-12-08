/* eslint-disable @typescript-eslint/no-explicit-any -- request body is validated by the immutable decision service. */
import { NextResponse } from "next/server";
import { currentHostServesProduct } from "@/lib/prod-co-bid/product-auth";
import { ProposalDecisionError, recordProposalDecision } from "@/lib/prod-co-bid/proposal-decision";
import { logError } from "@/lib/logger";

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  if (!(await currentHostServesProduct())) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { token } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "revisionId, contentHash, action, optionId, message, and idempotencyKey are required." }, { status: 400 });
  try {
    const decision = await recordProposalDecision({ token, request: body as Record<string, unknown> } as any);
    return NextResponse.json({ decision, message: "Your decision was recorded. The production company will follow up." }, { status: decision.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof ProposalDecisionError) {
      return NextResponse.json({ error: error.message, code: error.code, replayed: error.replayed, isCurrent: error.isCurrent }, { status: error.status });
    }
    logError({ route: "POST /api/prod-co-bid/public/proposals/[token]/decisions" }, error);
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
