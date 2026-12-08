/**
 * Nearest Hospital lookup. Phase 2 PR G.
 *
 * POST /api/production/callsheets/[id]/hospital
 *   Looks up the nearest hospital to the call sheet's locationAddress via
 *   Google Places + Distance Matrix and writes hospitalName, hospitalAddress,
 *   hospitalPhone, hospitalDistance. Returns the resolved record or a
 *   structured reason when the lookup couldn't run.
 *
 * CLONE-NOTE(PE): the lookup is fully address-derived (Google Places keyed by
 * GOOGLE_MAPS_API_KEY); no per-tenant hardcoded facility list. Without a key
 * it returns { ok: false, reason: "no_key" } and the producer enters the
 * hospital manually.
 */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
// PE seam: the donor's cookie adminGuard is the twin's authorizeRequest
// session gate.
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { findNearestHospital } from "@/lib/places/hospital-lookup";

async function POST_inner(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;

  try {
    const callSheet = await prisma.callSheet.findFirst({
      where: { id },
      select: { id: true, locationAddress: true },
    });
    if (!callSheet) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const result = await findNearestHospital(callSheet.locationAddress ?? "");
    if (!result.ok) {
      return NextResponse.json({ ok: false, reason: result.reason, message: result.message });
    }

    const updated = await prisma.callSheet.update({
      where: { id },
      data: {
        hospitalName: result.hospital.name,
        hospitalAddress: result.hospital.address,
        hospitalPhone: result.hospital.phone,
        hospitalDistance: result.hospital.distance,
      },
      select: {
        hospitalName: true,
        hospitalAddress: true,
        hospitalPhone: true,
        hospitalDistance: true,
      },
    });

    return NextResponse.json({ ok: true, ...updated });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/hospital" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
