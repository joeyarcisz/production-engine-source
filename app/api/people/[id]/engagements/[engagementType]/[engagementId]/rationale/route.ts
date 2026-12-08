import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

const engagementTypes = ["booking", "dealmemo", "projectcast"] as const;
type EngagementType = (typeof engagementTypes)[number];

function isEngagementType(value: string): value is EngagementType {
  return engagementTypes.includes(value as EngagementType);
}

async function POSTInner(
  request: Request,
  {
    params,
  }: {
    params: Promise<{
      id: string;
      engagementType: string;
      engagementId: string;
    }>;
  },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { engagementType, engagementId } = await params;
  if (!isEngagementType(engagementType)) {
    return NextResponse.json(
      { ok: false, error: `engagementType must be one of: ${engagementTypes.join(", ")}.` },
      { status: 400 },
    );
  }
  const body = await request.json().catch(() => null);
  const rationale =
    typeof body?.rationale === "string" ? body.rationale.trim() : "";
  if (!rationale) {
    return NextResponse.json(
      { ok: false, error: "rationale cannot be empty." },
      { status: 400 },
    );
  }
  if (engagementType === "booking") {
    const row = await prisma.booking.findFirst({
      where: { id: engagementId },
      select: { id: true },
    });
    if (!row) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
    await prisma.booking.update({
      where: { id: engagementId },
      data: { rateVarianceRationale: rationale },
    });
  } else if (engagementType === "dealmemo") {
    const row = await prisma.dealMemo.findFirst({
      where: { id: engagementId },
      select: { id: true },
    });
    if (!row) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
    await prisma.dealMemo.update({
      where: { id: engagementId },
      data: { rateVarianceRationale: rationale },
    });
  } else {
    const row = await prisma.projectCast.findFirst({
      where: { id: engagementId },
      select: { id: true },
    });
    if (!row) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
    await prisma.projectCast.update({
      where: { id: engagementId },
      data: { rateVarianceRationale: rationale },
    });
  }
  return NextResponse.json({ ok: true, rationale });
}

export const POST = withTenantRoute(POSTInner);
