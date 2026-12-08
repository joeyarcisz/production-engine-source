// Manual fallback for the scheduled QuickBooks read-sync route.
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logError } from "@/lib/logger";
import { reconcileAllActiveTenants } from "@/lib/quickbooks-reconcile-all-tenants";

const ROUTE = "GET /api/cron/qb-reconcile";

export const maxDuration = 60;

export async function GET(request: Request) {
  const unauthorized = verifyCronSecret(request);
  if (unauthorized) return unauthorized;

  try {
    const summary = await reconcileAllActiveTenants();
    return NextResponse.json({ status: "ok", ...summary });
  } catch (error) {
    logError({ route: ROUTE }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
