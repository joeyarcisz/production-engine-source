import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { generateSetupToken } from "@/lib/client-auth";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;

    const clients = await prisma.clientProjectAccess.findMany({
      where: { projectId },
      include: {
        clientUser: {
          select: { id: true, email: true, name: true, company: true, role: true, lastLoginAt: true, createdAt: true },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(clients.map((c) => ({
      id: c.clientUser.id,
      email: c.clientUser.email,
      name: c.clientUser.name,
      company: c.clientUser.company,
      role: c.clientUser.role,
      accessRole: c.role,
      lastLoginAt: c.clientUser.lastLoginAt,
      createdAt: c.clientUser.createdAt,
    })));
  } catch (error) {
    logError({ route: "GET /api/admin/portal/[projectId]/clients" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;
    const body = await request.json();

    if (!body.email || typeof body.email !== "string") {
      return NextResponse.json({ error: "Email required" }, { status: 400 });
    }
    if (!body.name || typeof body.name !== "string") {
      return NextResponse.json({ error: "Name required" }, { status: 400 });
    }

    // The project in the URL must belong to this workspace. The access row is
    // stamped with this workspace's id, but its projectId is a plain
    // reference, so without this check an admin could grant their own client
    // access to another workspace's project.
    const deniedProject = await assertRelationTenant(prisma.project, projectId);
    if (deniedProject) return deniedProject;

    const email = body.email.toLowerCase().trim();

    const clientUser = await prisma.$transaction(async (tx) => {
      const tenantId = requireTenant().tenantId;
      const existingUser = await tx.clientUser.findFirst({
        where: { tenantId, email },
      });

      const user = existingUser ?? await tx.clientUser.create({
        data: {
          tenantId,
          email,
          name: body.name.trim(),
          company: body.company?.trim() || null,
          role: body.role || "primary",
        },
      });

      const existingAccess = await tx.clientProjectAccess.findFirst({
        where: { clientUserId: user.id, projectId },
      });

      if (existingAccess) {
        throw new Error("ACCESS_EXISTS");
      }

      await tx.clientProjectAccess.create({
        data: {
          tenantId,
          clientUserId: user.id,
          projectId,
          role: body.accessRole || "viewer",
        },
      });

      return user;
    });

    let setupLink = null;
    if (!clientUser.passwordHash) {
      const token = await generateSetupToken(clientUser.id);
      const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://production-engine.com";
      setupLink = `${baseUrl}/portal/setup?token=${token}`;
    }

    return NextResponse.json({
      success: true,
      client: { id: clientUser.id, email: clientUser.email, name: clientUser.name },
      setupLink,
    }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "ACCESS_EXISTS") {
      return NextResponse.json({ error: "Client already has access to this project" }, { status: 409 });
    }
    logError({ route: "POST /api/admin/portal/[projectId]/clients" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
