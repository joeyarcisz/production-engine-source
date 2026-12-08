import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function GETInner(request: Request) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;

  const url = new URL(request.url);
  const rightsWindowId =
    url.searchParams.get("rightsWindowId") ?? undefined;
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const acknowledgedParam = url.searchParams.get("acknowledged");
  const firedParam = url.searchParams.get("fired");
  const since = url.searchParams.get("since") ?? undefined;

  const acknowledgedFilter =
    acknowledgedParam === "true"
      ? { acknowledgedAt: { not: null } }
      : acknowledgedParam === "false"
        ? { acknowledgedAt: null }
        : {};
  const firedFilter =
    firedParam === "true"
      ? { firedAt: { not: null } }
      : firedParam === "false"
        ? { firedAt: null }
        : {};

  try {
    const events = await prisma.expirationEvent.findMany({
      where: {
        ...(rightsWindowId ? { rightsWindowId } : {}),
        ...(projectId
          ? { rightsWindow: { projectId } }
          : {
              rightsWindow: { project: { deletedAt: null } },
            }),
        ...acknowledgedFilter,
        ...firedFilter,
        ...(since ? { createdAt: { gte: new Date(since) } } : {}),
      },
      include: {
        rightsWindow: {
          select: {
            id: true,
            mediaScope: true,
            territory: true,
            endsAt: true,
            deliverable: {
              select: { id: true, title: true, projectId: true },
            },
          },
        },
      },
      orderBy: [{ firedAt: "desc" }, { daysBefore: "asc" }],
      take: 200,
    });
    return NextResponse.json(events);
  } catch (error) {
    logError({ route: "GET /api/traffic/expiration-events" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
