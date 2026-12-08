import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { disconnectSaturation, saturationStatus } from "@/lib/saturation/import";

// Connecting happens through Sign in with Saturation (oauth/start, oauth/callback).

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json(await saturationStatus());
}

async function DELETEInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  await disconnectSaturation();
  return NextResponse.json(await saturationStatus());
}

export const GET = withTenantRoute(GETInner);
export const DELETE = withTenantRoute(DELETEInner);
