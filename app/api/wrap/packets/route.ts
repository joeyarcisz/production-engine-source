import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { compileWrapPacket } from "@/lib/wrap-packet";
import { formatZodError } from "@/lib/validations";

const CreateSchema = z.object({
  projectId: z.string().min(1),
  notes: z.string().optional(),
});

async function POSTInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const session = await getSessionUserFromRequest();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = CreateSchema.parse(await request.json());

    const project = await prisma.project.findFirst({
      where: { id: body.projectId },
      select: { id: true, status: true, deletedAt: true },
    });
    if (!project || project.deletedAt !== null) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    // Determine next version for this project
    const latest = await prisma.wrapPacket.findFirst({
      where: { projectId: body.projectId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const version = (latest?.version ?? 0) + 1;

    let contentJson;
    try {
      contentJson = await compileWrapPacket(body.projectId);
    } catch (compileErr) {
      // compileWrapPacket throws on archived or missing projects; treat as 404
      logError(
        { route: "POST /api/wrap/packets (compile)" },
        compileErr,
      );
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const packet = await prisma.wrapPacket.create({
      data: {
        tenantId: requireTenant().tenantId,
        project: { connect: { id: body.projectId } },
        version,
        // contentJson is a Prisma.JsonValue; cast through unknown to satisfy the
        // compiler since WrapPacketContent is structurally JSON-compatible.
        contentJson: contentJson as unknown as import("@prisma/client").Prisma.InputJsonValue,
        notes: body.notes ?? null,
        compiledByUserId: session.id,
      },
      include: {
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Compiled wrap packet v${version}`,
        projectId: body.projectId,
        metadata: {
          action: "compile_wrap_packet",
          packetId: packet.id,
          version,
        },
      });
    } catch (actErr) {
      logError({ route: "POST /api/wrap/packets (activity)" }, actErr);
    }

    return NextResponse.json(packet, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/wrap/packets" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;

  try {
    const packets = await prisma.wrapPacket.findMany({
      where: {
        ...(projectId
          ? { projectId }
          : { project: { deletedAt: null } }),
      },
      include: {
      },
      orderBy: { version: "desc" },
      take: 200,
    });
    return NextResponse.json(packets);
  } catch (error) {
    logError({ route: "GET /api/wrap/packets" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
