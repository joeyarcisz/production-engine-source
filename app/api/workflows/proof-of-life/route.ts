import { NextResponse } from "next/server";
import { start } from "workflow/api";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logError } from "@/lib/logger";
import { proofOfLifeWorkflow } from "@/lib/workflows/proof-of-life";

export async function GET(request: Request) {
  const unauthorized = verifyCronSecret(request);
  if (unauthorized) return unauthorized;

  try {
    const run = await start(proofOfLifeWorkflow, [new Date().toISOString()]);
    return NextResponse.json({ ok: true, runId: run.runId });
  } catch (error) {
    logError({ route: "GET /api/workflows/proof-of-life" }, error);
    return NextResponse.json(
      { error: "Failed to start workflow" },
      { status: 500 },
    );
  }
}
