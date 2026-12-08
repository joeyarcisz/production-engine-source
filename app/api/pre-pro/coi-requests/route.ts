import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { COI_TRIGGER_KINDS } from "@/lib/pre-pro/coi-triggers";
import { zodMessage } from "@/lib/zod-message";

const schema = z.object({
  projectId: z.string().min(1),
  triggerKind: z.enum(COI_TRIGGER_KINDS),
  description: z.string().trim().min(1),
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
  const project = await prisma.project.findFirst({
    where: { id: parsed.data.projectId, deletedAt: null },
    select: { id: true },
  });
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  const row = await prisma.insuranceRequest.create({
    data: {
      tenantId: auth.tenantId,
      projectId: parsed.data.projectId,
      triggerKind: parsed.data.triggerKind,
      description: parsed.data.description,
      requestedByUserId: auth.id,
      notes: parsed.data.notes || null,
    },
    include: { _count: { select: { records: true } } },
  });
  return NextResponse.json(row, { status: 201 });
}

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") || undefined;
  const triggerKind = url.searchParams.get("triggerKind") || undefined;
  const rows = await prisma.insuranceRequest.findMany({
    where: {
      project: { deletedAt: null },
      ...(projectId ? { projectId } : {}),
      ...(triggerKind ? { triggerKind } : {}),
    },
    include: { _count: { select: { records: true } } },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  return NextResponse.json(rows);
}

export const POST = withTenantRoute(POSTInner);
export const GET = withTenantRoute(GETInner);
