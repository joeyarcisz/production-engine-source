import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  AGREEMENT_STATUSES,
  DEFAULT_AGREEMENT_STATUS,
  isAgreementStatus,
} from "@/lib/location-agreement-status";

/**
 * Record an uploaded location agreement.
 *
 * The Locations tab uploads the file first and posts what the upload returned:
 * fileName, fileUrl, fileType. This route used to read title/status/notes
 * instead, so it answered 400 on every upload a producer made and the table
 * never held a row.
 */
async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const id = (await params).id;
  if (!(await prisma.location.findFirst({ where: { id } }))) {
    return NextResponse.json({ error: "Location not found" }, { status: 404 });
  }

  const body = (await request.json()) as Record<string, unknown>;
  const fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
  const fileUrl = typeof body.fileUrl === "string" ? body.fileUrl.trim() : "";
  if (!fileName || !fileUrl) {
    return NextResponse.json(
      { error: "Upload the agreement file first. Its name and link are both required." },
      { status: 400 },
    );
  }

  const requested = typeof body.status === "string" ? body.status.trim().toUpperCase() : "";
  if (requested && !isAgreementStatus(requested)) {
    return NextResponse.json(
      { error: `Status must be one of ${AGREEMENT_STATUSES.join(", ")}.` },
      { status: 400 },
    );
  }

  return NextResponse.json(
    await prisma.locationAgreement.create({
      data: {
        tenantId: auth.tenantId,
        locationId: id,
        fileName,
        fileUrl,
        fileType: typeof body.fileType === "string" && body.fileType.trim()
          ? body.fileType.trim()
          : "application/pdf",
        status: requested || DEFAULT_AGREEMENT_STATUS,
      },
    }),
    { status: 201 },
  );
}

export const POST = withTenantRoute(POST_inner);
