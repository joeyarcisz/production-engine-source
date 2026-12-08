import { NextResponse } from "next/server";
import { z } from "zod";

import { logActivity } from "@/lib/activity";
import { adminDateInputSchema, normalizeAdminDateInput } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  deleteVendorCommitment,
  getVendorCommitmentDetail,
  updateVendorCommitment,
} from "@/lib/vendor-commitment-detail";
import { zodMessage } from "@/lib/zod-message";

// Status is not editable here. booked -> active -> fulfilled runs through
// [id]/status (it needs the transition table and an optimistic flip), and
// cancel through [id]/cancel (it also voids the commitment's ledger row).
// updateVendorCommitment re-asserts the supersession invariant for the edits
// that DO land here, so a rate change cannot double-count a vendor that a
// purchase order already carries.
const UpdateSchema = z.object({
  description: z.string().trim().min(1).optional(),
  startDate: adminDateInputSchema.nullable().optional(),
  endDate: adminDateInputSchema.nullable().optional(),
  rateCents: z.number().int().nonnegative().nullable().optional(),
  notes: z.string().nullable().optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

async function GETInner(_request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;
  try {
    const commitment = await getVendorCommitmentDetail(id);
    if (!commitment) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(commitment);
  } catch (error) {
    logError({ route: "GET /api/vendor-commitments/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCHInner(request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;
  try {
    const body = UpdateSchema.safeParse(await request.json());
    if (!body.success) {
      return NextResponse.json(
        { error: zodMessage(body.error) },
        { status: 400 },
      );
    }
    const result = await updateVendorCommitment(id, {
      ...(body.data.description !== undefined
        ? { description: body.data.description }
        : {}),
      ...(body.data.startDate !== undefined
        ? { startDate: normalizeAdminDateInput(body.data.startDate) }
        : {}),
      ...(body.data.endDate !== undefined
        ? { endDate: normalizeAdminDateInput(body.data.endDate) }
        : {}),
      ...(body.data.rateCents !== undefined
        ? { rateCents: body.data.rateCents }
        : {}),
      ...(body.data.notes !== undefined ? { notes: body.data.notes } : {}),
    });
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (result.outcome === "terminal") {
      return NextResponse.json(
        { error: `Cannot edit commitment in status ${result.status}` },
        { status: 409 },
      );
    }
    try {
      await logActivity({
        type: "updated",
        description: "Updated commitment",
        projectId: result.commitment.projectId,
      });
    } catch (error) {
      logError({ route: "PATCH /api/vendor-commitments/[id] (activity)" }, error);
    }
    return NextResponse.json(result.commitment);
  } catch (error) {
    logError({ route: "PATCH /api/vendor-commitments/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETEInner(_request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;
  try {
    const result = await deleteVendorCommitment(id);
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (result.outcome === "purchase_orders") {
      return NextResponse.json({ error: result.error }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/vendor-commitments/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
