import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, requireAdminUser, assertRelationTenant } from "@/lib/admin-auth";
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

async function GET_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { searchParams } = new URL(request.url);
    const includeDeleted = searchParams.get("includeDeleted") === "true";

    const opportunities = await prisma.opportunity.findMany({
      where: includeDeleted ? {} : { deletedAt: null },
      include: { contact: true },
      orderBy: { updatedAt: "desc" },
    });

    // PE seam (C2): rows serialize with PE field names (stage enum,
    // valueLowCents / valueHighCents integer cents). In-repo consumers read
    // id / title / contactId (EstimateBuilder dropdown) so no dollar
    // conversion happens on this read boundary.
    return NextResponse.json(opportunities);
  } catch (error) {
    logError({ route: "GET /api/people/opportunities" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const parsed = opportunityWriteSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;

    if (!body.title || !body.title.trim()) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    // Client-supplied RELATION FK, validated in the caller's tenant before it
    // reaches `data:` (the scoping extension never inspects FKs there).
    const deniedContact = await assertRelationTenant(prisma.contact, body.contactId);
    if (deniedContact) return deniedContact;

    const opportunity = await prisma.opportunity.create({
      data: {
        tenantId: user.tenantId,
        title: body.title.trim(),
        company: body.company?.trim() || null,
        // PE seam: donor's nine-stage pipeline folds onto the PE enum.
        stage: body.stage !== undefined ? toPeOpportunityStage(body.stage) : "LEAD",
        // PE seam (C2): donor Float dollars convert to integer cents here,
        // exactly once at the write boundary.
        valueLowCents:
          body.estimatedValueLow != null ? dollarsToCents(body.estimatedValueLow) : null,
        valueHighCents:
          body.estimatedValueHigh != null ? dollarsToCents(body.estimatedValueHigh) : null,
        lastTouch: normalizeAdminDateInput(body.lastTouch),
        nextAction: body.nextAction?.trim() || null,
        owner: body.owner?.trim() || null,
        priority: body.priority ?? null,
        notes: body.notes?.trim() || null,
        contactId: body.contactId || null,
      },
    });

    await logActivity({
      type: "created",
      description: `Opportunity created: ${opportunity.title}`,
      opportunityId: opportunity.id,
      contactId: body.contactId || undefined,
    });

    return NextResponse.json(opportunity, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/people/opportunities" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
