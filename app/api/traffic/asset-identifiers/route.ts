import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import { listAssetIdentifiers } from "@/lib/traffic-collection-reads";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const createSchema = z.object({
  deliverableId: z.string().min(1),
  kind: z.string().trim().min(1),
  value: z.string().trim().min(1),
  issuedAt: z.string().optional(),
  notes: z.string().optional(),
});

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const parsed = createSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }

  const deliverable = await prisma.deliverable.findFirst({
    where: { id: parsed.data.deliverableId },
    select: { id: true, projectId: true },
  });
  if (!deliverable) {
    return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
  }

  const closedRefusal = await refuseIfProjectClosed(
    deliverable.projectId,
    "add a spot code",
  );
  if (closedRefusal) return closedRefusal;

  const row = await prisma.assetIdentifier.create({
    data: {
      tenantId: auth.tenantId,
      deliverableId: parsed.data.deliverableId,
      kind: parsed.data.kind,
      value: parsed.data.value,
      issuedAt: parsed.data.issuedAt ? new Date(parsed.data.issuedAt) : null,
      notes: parsed.data.notes || null,
    },
  });

  return NextResponse.json(row, { status: 201 });
}

export const POST = withTenantRoute(POSTInner);

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  try {
    return NextResponse.json(
      await listAssetIdentifiers({
        deliverableId: url.searchParams.get("deliverableId") ?? undefined,
        kind: url.searchParams.get("kind") ?? undefined,
      }),
    );
  } catch (error) {
    console.error("GET /api/traffic/asset-identifiers", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
