import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logError } from "@/lib/logger";
import { runCrewLivenessSweep } from "@/lib/crew-liveness-sweep";

const ROUTE = "GET /api/cron/crew-liveness";

// Matches GLM's 180-second ceiling for an 80-site bounded HEAD sweep.
export const maxDuration = 180;

export async function GET(request: Request) {
  const unauthorized = verifyCronSecret(request);
  if (unauthorized) return unauthorized;

  try {
    return NextResponse.json(await runCrewLivenessSweep({ now: new Date() }));
  } catch (error) {
    logError({ route: ROUTE }, error as Error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
