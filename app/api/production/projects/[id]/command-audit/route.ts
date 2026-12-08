import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { ProjectCommandStateNotFoundError } from "@/lib/production-intelligence/load-project-command-state";
import { runProjectCommandAudit } from "@/lib/production-intelligence/run-project-command-audit";
import { isPrismaSchemaUnavailableError } from "@/lib/production-intelligence/schema-errors";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function GET_inner(_request: Request, { params }: RouteContext) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  const { id } = await params;

  try {
    const audit = await runProjectCommandAudit({
      projectId: id,
      generatedBy: "system",
      persist: false,
    });
    return NextResponse.json(audit);
  } catch (error) {
    if (error instanceof ProjectCommandStateNotFoundError) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (isPrismaSchemaUnavailableError(error)) {
      return NextResponse.json(
        {
          error: "Project command intelligence schema is not deployed",
          detail: "Apply pending Prisma migrations before refreshing Command.",
        },
        { status: 503 },
      );
    }
    logError({ route: "GET /api/production/projects/[id]/command-audit", projectId: id }, error);
    return NextResponse.json({ error: "Failed to refresh command state" }, { status: 500 });
  }
}

async function POST_inner(_request: Request, { params }: RouteContext) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  const { id } = await params;

  try {
    const audit = await runProjectCommandAudit({
      projectId: id,
      generatedBy: "user",
      persist: true,
    });
    return NextResponse.json(audit, { status: 201 });
  } catch (error) {
    if (error instanceof ProjectCommandStateNotFoundError) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (isPrismaSchemaUnavailableError(error)) {
      return NextResponse.json(
        {
          error: "Project command intelligence schema is not deployed",
          detail: "Apply pending Prisma migrations before saving Command state.",
        },
        { status: 503 },
      );
    }
    logError({ route: "POST /api/production/projects/[id]/command-audit", projectId: id }, error);
    return NextResponse.json({ error: "Failed to save command state" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
