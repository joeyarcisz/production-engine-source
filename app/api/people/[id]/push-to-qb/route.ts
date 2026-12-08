import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { pushCrewVendorProfile } from "@/lib/quickbooks-sync";
import { withTenantRoute } from "@/lib/route-tenant";

async function POSTInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  try {
    const crew = await prisma.crewMember.findFirst({
      where: {
        tenantId: auth.tenantId,
        personId: id,
        deletedAt: null,
        qbVendorId: { not: null },
      },
      select: { id: true },
    });
    if (!crew) {
      return NextResponse.json(
        {
          error:
            "This person has no linked QuickBooks vendor yet. Create a crew invoice first to mint one.",
        },
        { status: 400 },
      );
    }

    const result = await pushCrewVendorProfile(crew.id);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error ?? "The profile push did not go through." },
        { status: 502 },
      );
    }
    return NextResponse.json(result);
  } catch (error) {
    logError({ route: "POST /api/people/[id]/push-to-qb" }, error);
    return NextResponse.json(
      { error: "Failed to push profile to QuickBooks" },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
