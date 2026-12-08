import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const packet = await prisma.wrapPacket.findFirst({
      where: { id },
      include: {
        project: { select: { id: true, name: true } },
      },
    });
    if (!packet) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(packet);
  } catch (error) {
    logError({ route: "GET /api/wrap/packets/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/**
 * Wrap packets are intentionally hard-deletable. A compile error in an earlier
 * lib may produce a malformed contentJson, and the user should be able to
 * discard that artifact and re-compile a fresh packet. The canonical record of
 * truth is the underlying project data, not any one compiled packet.
 */
async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const existing = await prisma.wrapPacket.findFirst({
      where: { id },
      select: { id: true, projectId: true, version: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.wrapPacket.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted wrap packet v${existing.version}`,
        projectId: existing.projectId,
        metadata: {
          action: "delete_wrap_packet",
          packetId: id,
          version: existing.version,
        },
      });
    } catch (actErr) {
      logError({ route: "DELETE /api/wrap/packets/[id] (activity)" }, actErr);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/wrap/packets/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const DELETE = withTenantRoute(DELETEInner);
