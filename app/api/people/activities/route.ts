import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import type { ActivityType } from "@prisma/client";

async function GET_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  try {
    const query = new URL(request.url).searchParams;
    const where: Record<string, string> = {};
    for (const key of ["contactId", "opportunityId", "crewMemberId"] as const) {
      const value = query.get(key);
      if (value) where[key] = value;
    }
    const requestedLimit = Number.parseInt(query.get("limit") || "50", 10);
    const activities = await prisma.activity.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: Math.min(
        Number.isFinite(requestedLimit) ? requestedLimit : 50,
        100,
      ),
      include: {
        contact: { select: { id: true, name: true } },
        opportunity: { select: { id: true, title: true } },
      },
    });
    return NextResponse.json(activities);
  } catch (error) {
    logError({ route: "GET /api/people/activities" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POST_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const type = typeof body.type === "string" ? body.type : "";
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    if (!description || !["note", "call", "meeting"].includes(type)) {
      return NextResponse.json(
        { error: "A valid type and description are required" },
        { status: 400 },
      );
    }
    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.contact, typeof body.contactId === "string" ? body.contactId : null],
      [prisma.opportunity, typeof body.opportunityId === "string" ? body.opportunityId : null],
      [prisma.crewMember, typeof body.crewMemberId === "string" ? body.crewMemberId : null],
    ]);
    if (deniedRelation) return deniedRelation;

    const activity = await logActivity({
      type: type as ActivityType,
      description,
      contactId:
        typeof body.contactId === "string" ? body.contactId : undefined,
      opportunityId:
        typeof body.opportunityId === "string" ? body.opportunityId : undefined,
      crewMemberId:
        typeof body.crewMemberId === "string" ? body.crewMemberId : undefined,
    });
    return NextResponse.json(activity, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/people/activities" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
