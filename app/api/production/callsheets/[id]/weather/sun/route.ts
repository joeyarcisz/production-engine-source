/**
 * Call Sheet Sun Times.
 *
 * POST /api/production/callsheets/[id]/weather/sun
 *   Resolves sunrise and sunset for the call sheet's shoot date and
 *   location from Open-Meteo and writes them when they are blank.
 *
 * Why this is separate from the Tomorrow.io weather sync next door:
 * that one needs TOMORROW_IO_API_KEY, and its refresh control is hidden
 * on a workspace without one. Sunrise and sunset are the line on a call
 * sheet that tells a crew when the light goes, so the crew sheet cannot
 * depend on a key most workspaces do not have. Open-Meteo needs none.
 *
 * Null-fill only. A time the producer typed is never overwritten, and
 * the response always carries the values the crew will actually read.
 */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
// PE seam: the donor's cookie adminGuard is the twin's authorizeRequest
// session gate.
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import {
  resolveCallSheetSunTimes,
  SUN_TIMES_SELECT,
} from "@/lib/production-intelligence/weather-resolve";

async function POST_inner(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;

  try {
    // findFirst, not findUnique: the tenant scope is a where-clause
    // extension, and a bare-id findUnique would read across workspaces.
    const callSheet = await prisma.callSheet.findFirst({
      where: { id },
      select: SUN_TIMES_SELECT,
    });
    if (!callSheet) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const fill = await resolveCallSheetSunTimes(callSheet);

    if (Object.keys(fill.updates).length > 0) {
      await prisma.callSheet.update({ where: { id }, data: fill.updates });
    }

    return NextResponse.json({
      ok: fill.ok,
      reason: fill.reason,
      filled: Object.keys(fill.updates),
      sunrise: fill.sunrise,
      sunset: fill.sunset,
    });
  } catch (error) {
    logError(
      { route: "POST /api/production/callsheets/[id]/weather/sun" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
