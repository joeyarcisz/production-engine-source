import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import {
  formatZodError,
  normalizeAdminDateInput,
  updateContactSchema,
} from "@/lib/validations";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    // Use findFirst (not findUnique) so the tenant-scoping Prisma extension
    // injects tenantId into the where clause. findUnique bypasses scoping.
    const contact = await prisma.contact.findFirst({
      where: { id },
      // Soft-deleted opportunities must not render on the Contact detail
      // card. Without the filter, archived opps surface mixed in with
      // active ones, and the producer sees stale pipeline state.
      include: { opportunities: { where: { deletedAt: null } } },
    });

    if (!contact) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(contact);
  } catch (error) {
    logError({ route: "GET /api/people/contacts/[id]" }, error);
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
    const parsed = updateContactSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;

    // Fetch existing to detect stage change.
    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    const existing = await prisma.contact.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name.trim();
    if (body.company !== undefined) data.company = body.company?.trim() || null;
    if (body.email !== undefined) {
      const newEmail = body.email?.trim() || null;
      if (newEmail !== (existing.email ?? null)) data.email = newEmail;
    }
    if (body.phone !== undefined) data.phone = body.phone?.trim() || null;
    if (body.stage !== undefined) data.stage = body.stage;
    if (body.lastContact !== undefined)
      data.lastContact = normalizeAdminDateInput(body.lastContact);
    if (body.nextAction !== undefined) data.nextAction = body.nextAction?.trim() || null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.sourceFiles !== undefined) data.sourceFiles = body.sourceFiles?.trim() || null;
    if (body.instagram !== undefined) data.instagram = body.instagram?.trim() || null;
    if (body.billingStreet !== undefined) data.billingStreet = body.billingStreet?.trim() || null;
    if (body.billingCity !== undefined) data.billingCity = body.billingCity?.trim() || null;
    if (body.billingState !== undefined) data.billingState = body.billingState?.trim() || null;
    if (body.billingZip !== undefined) data.billingZip = body.billingZip?.trim() || null;

    const contact = await prisma.contact.update({
      where: { id },
      data,
    });

    if (body.stage !== undefined && body.stage !== existing.stage) {
      await logActivity({
        type: "stage_change",
        description: `Stage changed from ${existing.stage} to ${body.stage}`,
        contactId: id,
        metadata: { from: existing.stage, to: body.stage },
      });
    }

    return NextResponse.json(contact);
  } catch (error) {
    logError({ route: "PATCH /api/people/contacts/[id]" }, error);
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
    const existing = await prisma.contact.findFirst({
      where: { id },
      select: { id: true, name: true, deletedAt: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (existing.deletedAt) {
      return NextResponse.json({ error: "Contact already deleted" }, { status: 409 });
    }
    await prisma.contact.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    try {
      await logActivity({
        type: "updated",
        description: `Deleted contact: ${existing.name}`,
        contactId: id,
        metadata: { action: "soft_delete" },
      });
    } catch (activityError) {
      logError(
        { route: "DELETE /api/people/contacts/[id] (activity)" },
        activityError,
      );
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/people/contacts/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
