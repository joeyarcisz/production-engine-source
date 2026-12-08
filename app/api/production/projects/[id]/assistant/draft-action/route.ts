export const maxDuration = 60;

import { NextResponse } from "next/server";
import { z } from "zod";

import { ActionError, draftActionMessage } from "@/lib/assistant-action";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";

const requestBodySchema = z.object({
  runId: z.string().min(1),
  actionIndex: z.number().int().min(0).max(50),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function POSTInner(request: Request, { params }: RouteContext) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id: projectId } = await params;

  let body: z.infer<typeof requestBodySchema>;
  try {
    body = requestBodySchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Invalid request body. Expected { runId, actionIndex }." },
      { status: 400 },
    );
  }

  try {
    const result = await draftActionMessage({
      projectId,
      runId: body.runId,
      actionIndex: body.actionIndex,
      internalRecipient: { name: auth.name, email: auth.email },
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof ActionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logError(
      {
        route: "POST /api/production/projects/[id]/assistant/draft-action",
        projectId,
      },
      error,
    );
    return NextResponse.json({ error: "Failed to draft action" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
