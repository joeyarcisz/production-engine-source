import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import {
  opportunityWriteSchema,
  formatZodError,
  normalizeAdminDateInput,
} from "@/lib/validations";
import { toPeOpportunityStage } from "@/lib/people/opportunity-stage";
import { dollarsToCents } from "@/lib/money";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    const opportunity = await prisma.opportunity.findFirst({
      where: { id },
      include: { contact: true },
    });

    if (!opportunity) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // PE seam (C2): the row serializes with PE field names (stage enum,
    // valueLowCents / valueHighCents integer cents), matching the list route.
    return NextResponse.json(opportunity);
  } catch (error) {
    logError({ route: "GET /api/people/opportunities/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    const parsed = opportunityWriteSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;

    // Fetch existing to detect stage change.
    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    const existing = await prisma.opportunity.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // PE seam: donor stage strings (InlineStageDropdown sends the lowercase
    // nine-stage pipeline values) fold onto the PE enum before compare/write.
    const nextStage =
      body.stage !== undefined ? toPeOpportunityStage(body.stage) : undefined;

    const data: Record<string, unknown> = {};
    if (body.title !== undefined) data.title = body.title.trim();
    if (body.company !== undefined) data.company = body.company?.trim() || null;
    if (nextStage !== undefined) data.stage = nextStage;
    // PE seam (C2): donor Float dollars convert to integer cents here,
    // exactly once at the write boundary.
    if (body.estimatedValueLow !== undefined)
      data.valueLowCents =
        body.estimatedValueLow != null ? dollarsToCents(body.estimatedValueLow) : null;
    if (body.estimatedValueHigh !== undefined)
      data.valueHighCents =
        body.estimatedValueHigh != null ? dollarsToCents(body.estimatedValueHigh) : null;
    if (body.lastTouch !== undefined)
      data.lastTouch = normalizeAdminDateInput(body.lastTouch);
    if (body.nextAction !== undefined) data.nextAction = body.nextAction?.trim() || null;
    if (body.owner !== undefined) data.owner = body.owner?.trim() || null;
    if (body.priority !== undefined) data.priority = body.priority ?? null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.contactId !== undefined) data.contactId = body.contactId || null;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.contact, body.contactId || null);
    if (deniedRelation) return deniedRelation;

    const opportunity = await prisma.opportunity.update({
      where: { id },
      data,
    });

    if (nextStage !== undefined && nextStage !== existing.stage) {
      await logActivity({
        type: "stage_change",
        description: `Stage changed from ${existing.stage} to ${nextStage}`,
        opportunityId: id,
        contactId: existing.contactId ?? undefined,
        metadata: { from: existing.stage, to: nextStage },
      });
    }

    return NextResponse.json(opportunity);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/people/opportunities/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    const existing = await prisma.opportunity.findFirst({
      where: { id },
      select: { id: true, title: true, contactId: true, deletedAt: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (existing.deletedAt) {
      return NextResponse.json({ error: "Opportunity already deleted" }, { status: 409 });
    }
    await prisma.opportunity.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    try {
      await logActivity({
        type: "updated",
        description: `Deleted opportunity: ${existing.title}`,
        opportunityId: id,
        contactId: existing.contactId ?? undefined,
        metadata: { action: "soft_delete" },
      });
    } catch (activityError) {
      logError(
        { route: "DELETE /api/people/opportunities/[id] (activity)" },
        activityError,
      );
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/people/opportunities/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
