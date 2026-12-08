import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { AGREEMENT_STATUSES, isAgreementStatus } from "@/lib/location-agreement-status";

/**
 * Move an agreement between DRAFT, SENT and SIGNED.
 *
 * Status is the only editable field: the rest of the row is the uploaded file,
 * and replacing that means uploading again. This used to write whatever string
 * arrived, so an unrecognized status stored fine and then never satisfied the
 * SIGNED check the shoot gate runs.
 */
async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; agreementId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const { id, agreementId } = await params;
  if (!(await prisma.locationAgreement.findFirst({ where: { id: agreementId, locationId: id } }))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const body = (await request.json()) as Record<string, unknown>;
  const status = typeof body.status === "string" ? body.status.trim().toUpperCase() : "";
  if (!isAgreementStatus(status)) {
    return NextResponse.json(
      { error: `Status must be one of ${AGREEMENT_STATUSES.join(", ")}.` },
      { status: 400 },
    );
  }

  return NextResponse.json(
    await prisma.locationAgreement.update({ where: { id: agreementId }, data: { status } }),
  );
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; agreementId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const { id, agreementId } = await params;
  if (!(await prisma.locationAgreement.findFirst({ where: { id: agreementId, locationId: id } }))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.locationAgreement.delete({ where: { id: agreementId } });
  return NextResponse.json({ success: true });
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
