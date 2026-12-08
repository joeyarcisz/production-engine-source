import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { authorizeRequest, assertProjectTenant, getSessionUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { generateAccessCode } from "@/lib/client-auth";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;

    const codes = await prisma.clientAccessCode.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(codes);
  } catch (error) {
    logError({ route: "GET /api/admin/portal/[projectId]/codes" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { projectId } = await params;
    const ownershipError = await assertProjectTenant(projectId, session.tenantId);
    if (ownershipError) return ownershipError;
    const body = await request.json();

    let maxUses: number | null = null;
    if (body.maxUses != null) {
      const n = Number(body.maxUses);
      if (!Number.isInteger(n) || n < 1 || n > 10000) {
        return NextResponse.json({ error: "maxUses must be an integer between 1 and 10000" }, { status: 400 });
      }
      maxUses = n;
    }

    // Generate unique code with retry
    let code = generateAccessCode();
    let attempts = 0;
    while (attempts < 5) {
      const existing = await prisma.clientAccessCode.findFirst({ where: { code } });
      if (!existing) break;
      code = generateAccessCode();
      attempts++;
    }

    const accessCode = await prisma.clientAccessCode.create({
      data: {
        tenantId: requireTenant().tenantId,
        code,
        projectId,
        label: body.label?.trim() || null,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        maxUses,
      },
    });

    return NextResponse.json(accessCode, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/admin/portal/[projectId]/codes" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
