/**
 * Call Sheet Weather Sync. Phase 2 PR F.
 *
 * POST /api/production/callsheets/[id]/weather
 *   Fetches a 3-period forecast from Tomorrow.io for the call sheet's
 *   shootDate + locationAddress and writes the six summary/temp columns
 *   plus weatherFetchedAt. Returns the updated values along with a status
 *   reason when the fetch couldn't run (no key, no location, out of range).
 *
 *   It also fills sunrise and sunset, from Open-Meteo rather than
 *   Tomorrow.io. The editor sits those two fields beside the weather
 *   block, so a producer who runs this sync and watches the forecast
 *   land reads the sun times as handled too. Before this they were never
 *   written by any sync and printed blank on the crew sheet. The sun
 *   fill runs BEFORE the Tomorrow.io result is checked and uses a keyless
 *   API, so it still lands when the workspace has no TOMORROW_IO_API_KEY.
 */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
// PE seam: the donor's cookie adminGuard is the twin's authorizeRequest
// session gate.
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { fetchThreePeriodForecast } from "@/lib/weather/tomorrow-io";
import { resolveCallSheetSunTimes } from "@/lib/production-intelligence/weather-resolve";

async function POST_inner(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;

  try {
    const callSheet = await prisma.callSheet.findFirst({
      where: { id },
      select: {
        id: true,
        shootDate: true,
        locationAddress: true,
        sunrise: true,
        sunset: true,
        location: {
          select: {
            gps: true,
            address: true,
            city: true,
            state: true,
            zip: true,
            name: true,
          },
        },
      },
    });
    if (!callSheet) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Keyless, and deliberately ahead of the Tomorrow.io branch below:
    // a workspace with no weather key still gets its sun times.
    const sun = await resolveCallSheetSunTimes(callSheet);
    const sunData = sun.updates;

    const tenantConfig = await prisma.tenantConfig.findFirst({
      select: { ianaTimezone: true },
    });

    const result = await fetchThreePeriodForecast({
      shootDate: callSheet.shootDate.toISOString(),
      locationAddress: callSheet.locationAddress ?? "",
      ianaTimezone: tenantConfig?.ianaTimezone ?? "UTC",
    });

    if (!result.ok) {
      if (Object.keys(sunData).length > 0) {
        await prisma.callSheet.update({ where: { id }, data: sunData });
      }
      return NextResponse.json({
        ok: false,
        reason: result.reason,
        message: result.message,
        sunrise: sun.sunrise,
        sunset: sun.sunset,
        sunReason: sun.reason,
      });
    }

    const { morning, midday, evening } = result.forecast;
    const fetchedAt = new Date();
    const updated = await prisma.callSheet.update({
      where: { id },
      data: {
        weatherMorningSummary: morning.summary,
        weatherMorningTemp: morning.temp,
        weatherSummary: midday.summary,
        weatherTemp: midday.temp,
        weatherEveningSummary: evening.summary,
        weatherEveningTemp: evening.temp,
        weatherFetchedAt: fetchedAt,
        ...sunData,
      },
      select: {
        weatherMorningSummary: true,
        weatherMorningTemp: true,
        weatherSummary: true,
        weatherTemp: true,
        weatherEveningSummary: true,
        weatherEveningTemp: true,
        weatherFetchedAt: true,
        sunrise: true,
        sunset: true,
      },
    });

    return NextResponse.json({ ok: true, ...updated, sunReason: sun.reason });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/weather" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
