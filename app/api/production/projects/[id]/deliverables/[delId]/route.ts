import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { updateDeliverable, type DeliverableFields } from "@/lib/services/deliverables";
import { ServiceError } from "@/lib/services/common";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; delId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, delId } = await params;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: delId, projectId: id },
    });

    if (!deliverable) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(deliverable);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/deliverables/[delId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; delId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, delId } = await params;
    const body = await request.json();

    // The shared write path (lib/services/deliverables.ts): the deliverable
    // must be this project's, and a closed job refuses the edit. The columns
    // are built after both checks pass.
    const deliverable = await updateDeliverable({
      projectId: id,
      deliverableId: delId,
      buildData: () => {
        const data: DeliverableFields = {};
        if (body.title !== undefined) data.title = body.title.trim();
        if (body.description !== undefined) data.description = body.description?.trim() || null;
        if (body.format !== undefined) data.format = body.format?.trim() || null;
        if (body.duration !== undefined) data.duration = body.duration?.trim() || null;
        if (body.platform !== undefined) data.platform = body.platform?.trim() || null;
        if (body.status !== undefined) data.status = body.status;
        if (body.deliverySpecs !== undefined) data.deliverySpecs = body.deliverySpecs;
        if (body.dueDate !== undefined) data.dueDate = body.dueDate ? new Date(body.dueDate) : null;
        if (body.deliveredAt !== undefined) data.deliveredAt = body.deliveredAt ? new Date(body.deliveredAt) : null;
        if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
        if (body.externalUrl !== undefined) data.externalUrl = body.externalUrl?.trim() || null;
        if (body.clientVisible !== undefined) data.clientVisible = body.clientVisible === true;
        if (body.sortOrder !== undefined) data.sortOrder = body.sortOrder;
        return data;
      },
    });

    return NextResponse.json(deliverable);
  } catch (error) {
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logError({ route: "PATCH /api/production/projects/[id]/deliverables/[delId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; delId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, delId } = await params;

    const existing = await prisma.deliverable.findFirst({
      where: { id: delId, projectId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(id, "delete a deliverable");
    if (closedRefusal) return closedRefusal;

    await prisma.deliverable.delete({ where: { id: delId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/deliverables/[delId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
