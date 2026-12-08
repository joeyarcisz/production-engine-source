import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { compileDailyCommandCard } from "@/lib/daily-command-card";
import { logError } from "@/lib/logger";

async function GET_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: { id: true, projectId: true },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const card = await compileDailyCommandCard(dpr.projectId, dpr.id);
    return NextResponse.json(card);
  } catch (error) {
    logError({ route: "GET /api/shoot/dprs/[id]/command-card" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
