import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAdminUser, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { canTransitionCOI } from "@/lib/hold-status-machine";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

const namedInsuredSchema = z.object({
  name: z.string().trim().min(1),
  kind: z.enum(["agency", "client", "location"]),
});

const schema = z.object({
  status: z
    .enum([
      "requested",
      "certificate_received",
      "endorsement_pending",
      "endorsement_issued",
      "declined",
    ])
    .optional(),
  namedInsureds: z.array(namedInsuredSchema).nullable().optional(),
  certificateReceivedAt: z.string().datetime().nullable().optional(),
  endorsementReceivedAt: z.string().datetime().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  documentId: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const existing = await prisma.cOIRecord.findFirst({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(existing.projectId, "change a certificate");
  if (closedRefusal) return closedRefusal;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }
  const body = parsed.data;
  if (
    body.status !== undefined &&
    body.status !== existing.status &&
    !canTransitionCOI(existing.status, body.status)
  ) {
    return NextResponse.json(
      { error: `Invalid status transition from ${existing.status} to ${body.status}` },
      { status: 409 },
    );
  }
  // Client-supplied RELATION FK(s), validated in the caller's tenant before
  // they reach `data:` (the scoping extension never validates FKs there).
  const deniedDocument = await assertRelationTenant(prisma.document, body.documentId);
  if (deniedDocument) return deniedDocument;

  const row = await prisma.cOIRecord.update({
    where: { id },
    data: {
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.namedInsureds !== undefined
        ? {
            namedInsureds:
              (body.namedInsureds as Prisma.InputJsonValue | null) ??
              Prisma.JsonNull,
          }
        : {}),
      ...(body.certificateReceivedAt !== undefined
        ? {
            certificateReceivedAt: body.certificateReceivedAt
              ? new Date(body.certificateReceivedAt)
              : null,
          }
        : {}),
      ...(body.endorsementReceivedAt !== undefined
        ? {
            endorsementReceivedAt: body.endorsementReceivedAt
              ? new Date(body.endorsementReceivedAt)
              : null,
          }
        : {}),
      ...(body.expiresAt !== undefined
        ? { expiresAt: body.expiresAt ? new Date(body.expiresAt) : null }
        : {}),
      ...(body.documentId !== undefined ? { documentId: body.documentId } : {}),
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
    },
  });
  return NextResponse.json(row);
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const existing = await prisma.cOIRecord.findFirst({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(existing.projectId, "remove a certificate");
  if (closedRefusal) return closedRefusal;
  if (existing.status === "endorsement_issued") {
    return NextResponse.json(
      { error: "Cannot delete an issued COI" },
      { status: 409 },
    );
  }
  await prisma.cOIRecord.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
