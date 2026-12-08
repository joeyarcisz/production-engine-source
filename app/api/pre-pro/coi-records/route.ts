import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { requireAdminUser, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

const namedInsuredSchema = z.object({
  name: z.string().trim().min(1),
  kind: z.enum(["agency", "client", "location"]),
});

const schema = z.object({
  insuranceRequestId: z.string().min(1),
  status: z
    .enum([
      "requested",
      "certificate_received",
      "endorsement_pending",
      "endorsement_issued",
      "declined",
    ])
    .optional(),
  namedInsureds: z.array(namedInsuredSchema).optional(),
  certificateReceivedAt: z.string().datetime().optional(),
  endorsementReceivedAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
  documentId: z.string().optional(),
  notes: z.string().optional(),
});

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }
  const body = parsed.data;
  const insuranceRequest = await prisma.insuranceRequest.findFirst({
    where: { id: body.insuranceRequestId },
  });
  if (!insuranceRequest) {
    return NextResponse.json({ error: "Insurance request not found" }, { status: 404 });
  }
  const closedRefusal = await refuseIfProjectClosed(
    insuranceRequest.projectId,
    "record a certificate",
  );
  if (closedRefusal) return closedRefusal;
  // Client-supplied RELATION FK, validated in the caller's tenant before it
  // reaches `data:` (the scoping extension never validates FKs there).
  const deniedDocument = await assertRelationTenant(prisma.document, body.documentId);
  if (deniedDocument) return deniedDocument;

  const holderName =
    body.namedInsureds?.[0]?.name || insuranceRequest.description;
  const row = await prisma.cOIRecord.create({
    data: {
      tenantId: auth.tenantId,
      projectId: insuranceRequest.projectId,
      insuranceRequestId: insuranceRequest.id,
      holderName,
      status: body.status ?? "requested",
      namedInsureds: body.namedInsureds as Prisma.InputJsonValue | undefined,
      requestedAt: insuranceRequest.requestedAt,
      certificateReceivedAt: body.certificateReceivedAt
        ? new Date(body.certificateReceivedAt)
        : null,
      endorsementReceivedAt: body.endorsementReceivedAt
        ? new Date(body.endorsementReceivedAt)
        : null,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      documentId: body.documentId || null,
      notes: body.notes || null,
    },
  });
  return NextResponse.json(row, { status: 201 });
}

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const url = new URL(request.url);
  const insuranceRequestId =
    url.searchParams.get("insuranceRequestId") || undefined;
  const projectId = url.searchParams.get("projectId") || undefined;
  const rows = await prisma.cOIRecord.findMany({
    where: {
      ...(insuranceRequestId ? { insuranceRequestId } : {}),
      ...(projectId ? { projectId } : {}),
      project: { deletedAt: null },
    },
    include: {
      insuranceRequest: {
        select: { id: true, projectId: true, description: true },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  return NextResponse.json(rows);
}

export const POST = withTenantRoute(POSTInner);
export const GET = withTenantRoute(GETInner);
