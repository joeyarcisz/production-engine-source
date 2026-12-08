import { withPortalRoute } from "@/lib/portal-route";
import { NextResponse } from "next/server";
import { getClientSession } from "@/lib/client-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner() {
  try {
    const session = await getClientSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.type === "user") {
      const projects = await prisma.clientProjectAccess.findMany({
        where: {
          clientUserId: session.user.id,
          project: { deletedAt: null },
        },
        include: {
          project: {
            select: { id: true, name: true, clientName: true, portalConfig: true },
          },
        },
      });

      return NextResponse.json({
        type: "user",
        user: session.user,
        projects: projects.map((p) => ({
          id: p.project.id,
          title: p.project.name,
          clientName: p.project.clientName,
          stage: p.project.portalConfig?.stage || "discovery",
        })),
      });
    }

    if (session.type === "code") {
      const project = await prisma.project.findFirst({
        where: { id: session.projectId, deletedAt: null },
        select: { id: true, name: true, clientName: true },
      });

      return NextResponse.json({
        type: "code",
        projects: project ? [{ id: project.id, title: project.name, clientName: project.clientName }] : [],
      });
    }

    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  } catch (error) {
    logError({ route: "GET /api/portal/me" }, error);
    return NextResponse.json({ error: "Something went wrong on our end. Please try again." }, { status: 500 });
  }
}

export const GET = withPortalRoute(GET_inner);
