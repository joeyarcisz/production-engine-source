import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { OpportunityAIError, runOpportunityStrategy } from "@/lib/opportunity-ai";
import { withTenantRoute } from "@/lib/route-tenant";

/**
 * This route used to return `opportunity.nextAction` back to the producer who
 * typed it, record that as an assistant run, and stamp it `model:
 * "production-engine-rules"`. Nothing rendered the run, and the panel above
 * the button is computed deterministically from data the button never
 * changed, so the page looked identical after every click. It now runs a real
 * strategy read (lib/opportunity-ai.ts).
 */

const bodySchema = z.object({
  userPrompt: z.string().trim().max(2_000).optional(),
});

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  // The button posts no body; a producer note is optional.
  let userPrompt: string | undefined;
  const raw = await request.text();
  if (raw.trim()) {
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(parsedBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    userPrompt = parsed.data.userPrompt || undefined;
  }

  try {
    const { runId, strategy } = await runOpportunityStrategy({
      opportunityId: id,
      userPrompt,
    });
    return NextResponse.json({ runId, output: strategy });
  } catch (error) {
    if (error instanceof OpportunityAIError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logError({ route: "POST /api/people/opportunities/[id]/strategy" }, error);
    return NextResponse.json(
      { error: "The strategy could not be generated. Try again." },
      { status: 502 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
