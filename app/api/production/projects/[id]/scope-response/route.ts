import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import {
  ProjectClientScopeResponseError,
  recordProjectClientScopeResponse,
} from "@/lib/project-client-scope-response";
import { withTenantRoute } from "@/lib/route-tenant";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const scopeResponseSchema = z.object({
  action: z.enum(["confirm", "approve", "revise"]),
  message: z.string().trim().max(5000).optional().default(""),
  responderLabel: z.string().trim().max(160).optional(),
  source: z.string().trim().max(120).optional().default("project_engine_scope_response"),
  sourceLabel: z.string().trim().max(160).optional().default("Project Engine"),
  sourceUrl: z.string().trim().url().optional(),
});

async function POSTInner(request: Request, { params }: RouteContext) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const { id: projectId } = await params;

  let body: z.infer<typeof scopeResponseSchema>;
  try {
    body = scopeResponseSchema.parse(await request.json());
  } catch (error) {
    return NextResponse.json(
      { error: "Invalid scope response request", details: String(error) },
      { status: 400 },
    );
  }

  try {
    const result = await recordProjectClientScopeResponse({
      projectId,
      tenantId: auth.tenantId,
      action: body.action,
      message: body.message,
      source: body.source,
      sourceLabel: body.sourceLabel,
      sourceUrl: body.sourceUrl ?? null,
      clientLabel: body.responderLabel ?? null,
    });

    if (!result) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof ProjectClientScopeResponseError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }

    logError(
      { route: "POST /api/production/projects/[id]/scope-response" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
