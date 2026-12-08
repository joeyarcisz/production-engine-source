import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import {
  getLatestCashPosition,
  recordCashPosition,
} from "@/lib/cash-position";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";

const input = z.object({
  balanceCents: z.number().int(),
  notes: z.string().optional().nullable(),
});

async function GETInner() {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const latest = await getLatestCashPosition();
    return NextResponse.json(latest ?? null);
  } catch (error) {
    logError({ route: "GET /api/admin/cash-position" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POSTInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  try {
    const body = input.parse(await request.json());
    const snapshot = await recordCashPosition(body);
    try {
      await logActivity({
        type: "note",
        description: `Recorded cash position: $${(
          body.balanceCents / 100
        ).toLocaleString("en-US", { maximumFractionDigits: 0 })}`,
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/admin/cash-position (activity)" },
        activityError,
      );
    }
    return NextResponse.json(snapshot, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/admin/cash-position" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
