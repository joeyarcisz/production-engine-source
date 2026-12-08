import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { COI_TRIGGER_KINDS } from "@/lib/pre-pro/coi-triggers";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

// Same enum the create route enforces. This used to be a bare
// `z.string().min(1)`, so a request created as "drone" could be edited to
// "Drone" and quietly stop clearing the readiness engine's drone gap, which
// matches the value exactly.
const schema = z.object({
  triggerKind: z.enum(COI_TRIGGER_KINDS).optional(),
  description: z.string().trim().min(1).optional(),
  notes: z.string().nullable().optional(),
});

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const row = await prisma.insuranceRequest.findFirst({
    where: { id },
    include: {
      records: { orderBy: { createdAt: "desc" } },
      _count: { select: { records: true } },
    },
  });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(row);
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }
  const { id } = await params;
  const row = await prisma.insuranceRequest.findFirst({
    where: { id },
    select: { id: true, projectId: true },
  });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(row.projectId, "change a COI request");
  if (closedRefusal) return closedRefusal;
  return NextResponse.json(
    await prisma.insuranceRequest.update({
      where: { id },
      data: parsed.data,
    }),
  );
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const row = await prisma.insuranceRequest.findFirst({
    where: { id },
    select: { id: true, projectId: true, _count: { select: { records: true } } },
  });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(row.projectId, "withdraw a COI request");
  if (closedRefusal) return closedRefusal;
  // COIRecord.insuranceRequestId cascades on delete, so removing a request with
  // certificates against it destroys the certificates too. That is proof of
  // coverage, and losing it silently while clearing a duplicate request is not
  // a trade a producer would knowingly make. Detach the certificates first
  // (they survive with insuranceRequestId null and stay on the project) and
  // then the request can go.
  if (row._count.records > 0) {
    return NextResponse.json(
      {
        error:
          row._count.records === 1
            ? "This request has a certificate recorded against it. Deleting it would delete the certificate."
            : `This request has ${row._count.records} certificates recorded against it. Deleting it would delete them.`,
      },
      { status: 409 },
    );
  }
  await prisma.insuranceRequest.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
