import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { adminDateInputSchema, normalizeAdminDateInput } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { deletePreProHold } from "@/lib/pre-pro-hold-delete";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const UpdateSchema = z.object({
  reason: z.string().nullable().optional(),
  startDate: adminDateInputSchema.nullable().optional(),
  endDate: adminDateInputSchema.nullable().optional(),
  ownerUserId: z.string().nullable().optional(),
});

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;

  const { id } = await params;
  try {
    const hold = await prisma.hold.findFirst({ where: { id } });
    if (!hold) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (hold.status === "released") {
      return NextResponse.json({ error: "Cannot edit a released hold" }, { status: 409 });
    }
    if (hold.projectId) {
      const closedRefusal = await refuseIfProjectClosed(hold.projectId, "change a hold");
      if (closedRefusal) return closedRefusal;
    }

    const parsed = UpdateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });

    const { tenantId } = requireTenant();
    if (parsed.data.ownerUserId) {
      const owner = await prisma.membership.findFirst({
        where: { tenantId, clerkUserId: parsed.data.ownerUserId, status: "ACTIVE" },
        select: { id: true },
      });
      if (!owner) return NextResponse.json({ error: "Owner not found" }, { status: 404 });
    }

    const data: Prisma.HoldUncheckedUpdateInput = {};
    if (parsed.data.reason !== undefined) data.reason = parsed.data.reason;
    if (parsed.data.startDate !== undefined) data.startDate = normalizeAdminDateInput(parsed.data.startDate);
    if (parsed.data.endDate !== undefined) data.endDate = normalizeAdminDateInput(parsed.data.endDate);
    if (parsed.data.ownerUserId !== undefined) data.ownerUserId = parsed.data.ownerUserId;

    return NextResponse.json(await prisma.hold.update({ where: { id }, data }));
  } catch (error) {
    logError({ route: "PATCH /api/pre-pro/holds/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;

  const { id } = await params;

  try {
    const hold = await prisma.hold.findFirst({
      where: { id },
      select: { projectId: true },
    });
    if (!hold) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (hold.projectId) {
      const closedRefusal = await refuseIfProjectClosed(hold.projectId, "remove a hold");
      if (closedRefusal) return closedRefusal;
    }

    const result = await deletePreProHold(id);
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (result.outcome === "converted") {
      return NextResponse.json(
        { error: "Cannot delete a hold that converted to a booking" },
        { status: 409 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/pre-pro/holds/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const DELETE = withTenantRoute(DELETEInner);
export const PATCH = withTenantRoute(PATCHInner);
