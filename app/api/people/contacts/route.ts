import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import {
  contactCreateSchema,
  contactStageFilterSchema,
  formatZodError,
  normalizeAdminDateInput,
} from "@/lib/validations";
import type { Prisma } from "@prisma/client";

async function GET_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { searchParams } = new URL(request.url);
    const stageRaw = searchParams.get("stage");
    const includeDeleted = searchParams.get("includeDeleted") === "true";

    const where: Prisma.ContactWhereInput = {};
    if (stageRaw) {
      const parsed = contactStageFilterSchema.safeParse(stageRaw);
      if (!parsed.success) {
        return NextResponse.json(
          { error: `Invalid stage filter: ${formatZodError(parsed.error)}` },
          { status: 400 },
        );
      }
      where.stage = parsed.data;
    }
    if (!includeDeleted) {
      where.deletedAt = null;
    }

    const contacts = await prisma.contact.findMany({
      where,
      orderBy: { updatedAt: "desc" },
    });

    return NextResponse.json(contacts);
  } catch (error) {
    logError({ route: "GET /api/people/contacts" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const parsed = contactCreateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;

    const contact = await prisma.contact.create({
      data: {
        tenantId: user.tenantId,
        name: body.name.trim(),
        company: body.company?.trim() || null,
        email: body.email ? body.email.trim() : null,
        phone: body.phone ? body.phone.trim() : null,
        stage: body.stage,
        lastContact: normalizeAdminDateInput(body.lastContact),
        nextAction: body.nextAction?.trim() || null,
        notes: body.notes?.trim() || null,
        sourceFiles: body.sourceFiles?.trim() || null,
        instagram: body.instagram?.trim() || null,
        billingStreet: body.billingStreet?.trim() || null,
        billingCity: body.billingCity?.trim() || null,
        billingState: body.billingState?.trim() || null,
        billingZip: body.billingZip?.trim() || null,
      },
    });

    await logActivity({
      type: "created",
      description: `Contact created: ${contact.name}`,
      contactId: contact.id,
    });

    return NextResponse.json(contact, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/people/contacts" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
