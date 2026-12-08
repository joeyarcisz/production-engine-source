import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, requireAdminUser, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { Events } from "@/lib/analytics-events";
import { trackServerEvent } from "@/lib/server-analytics";
import {
  adminDateInputSchema,
  formatZodError,
  normalizeAdminDateInput,
} from "@/lib/validations";
import { clientIdForLinkedContact, ensureUnassignedClient } from "@/lib/crm";
import { generateEstimateNumberInTx } from "@/lib/estimate-number";
import { toEstimateDollars } from "@/lib/estimate-dollars";
import { EstimateStatus, type Prisma } from "@prisma/client";

const MAX_LONG_TEXT = 5000;

// ── Estimates ────────────────────────────────────────────
// Audit 2026-05-18 P0-5: POST /api/estimates was accepting `status: body.status`
// raw, so a scripted client could create an estimate already in ACCEPTED state
// and bypass the public approval flow PLUS the ACCEPTED-lock guard Cluster B
// added on the items routes. Create is now pinned to DRAFT. The list filter
// schema (z.nativeEnum(EstimateStatus)) replaces the `as` cast on GET.
const estimateStatusFilterSchema = z.nativeEnum(EstimateStatus);

const createEstimateSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  status: z.enum(["DRAFT"]).optional().default("DRAFT"),
  contactId: z.string().trim().max(64).optional().nullable(),
  opportunityId: z.string().trim().max(64).optional().nullable(),
  projectId: z.string().trim().max(64).optional().nullable(),
  shootDays: z.number().int().min(0).max(365).optional().nullable(),
  validUntil: adminDateInputSchema.optional().nullable(),
  notes: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
  clientNotes: z.string().trim().max(MAX_LONG_TEXT).optional().nullable(),
});

async function GET_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { searchParams } = new URL(request.url);
    const statusRaw = searchParams.get("status");

    const where: Prisma.EstimateWhereInput = {};
    if (statusRaw) {
      const parsedStatus = estimateStatusFilterSchema.safeParse(statusRaw);
      if (!parsedStatus.success) {
        return NextResponse.json(
          { error: `Invalid status filter: ${formatZodError(parsedStatus.error)}` },
          { status: 400 },
        );
      }
      where.status = parsedStatus.data;
    }
    const projectId = searchParams.get("projectId");
    if (projectId) {
      where.projectId = projectId;
    }

    // Estimates never hard-delete (sequential GLM-YYYY-NNN numbering), so this
    // list grows monotonically. Bound the query so it can never return an
    // unbounded result set. The cap sits far above current volume; if estimate
    // count ever approaches it, move this list to server-side pagination and
    // a server-computed pipeline total (the client currently sums the rows).
    const estimates = await prisma.estimate.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: 1000,
      include: {
        contact: {
          select: { id: true, name: true, company: true },
        },
      },
    });

    // PE seam (C2): rows store integer cents; the donor list payload is
    // dollars (EstimateList reads est.total), so divide by 100 on the read.
    return NextResponse.json(estimates.map(toEstimateDollars));
  } catch (error) {
    logError({ route: "GET /api/estimates" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const parsed = createEstimateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;

    // Client-supplied RELATION FKs, validated in the caller's tenant before
    // they reach `data:` (the scoping extension never inspects FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.contact, body.contactId],
      [prisma.opportunity, body.opportunityId],
      [prisma.project, body.projectId],
    ]);
    if (deniedRelation) return deniedRelation;

    // PE seam (Client-FK Migration B): every estimate carries a client; a
    // manual create adopts the tenant's reserved "Unassigned" client.
    const { id: unassignedClientId } = await ensureUnassignedClient();
    // ...unless the create already names a contact, in which case that
    // contact's client is the client. See clientIdForLinkedContact.
    const clientId =
      (await clientIdForLinkedContact({
        contactId: body.contactId || null,
        currentClientId: unassignedClientId,
      })) ?? unassignedClientId;

    // Audit 2026-05-18 P1-9: advisory lock + create in a single tx so the
    // read-next-number / write-row pair cannot race with a parallel POST.
    // We no longer need a retry loop because the lock serializes within
    // the tenant's year prefix. The allocator itself now lives in
    // lib/estimate-number.ts, shared with duplicate and the scope-engine
    // bridge, because two of the three copies had already lost the lock.
    const estimate = await prisma.$transaction(async (tx) => {
      const estimateNumber = await generateEstimateNumberInTx(tx, user.tenantId);
      return tx.estimate.create({
        data: {
          tenantId: user.tenantId,
          clientId,
          estimateNumber,
          title: body.title.trim(),
          status: body.status,
          contactId: body.contactId || null,
          opportunityId: body.opportunityId || null,
          projectId: body.projectId || null,
          shootDays: body.shootDays ?? null,
          validUntil: normalizeAdminDateInput(body.validUntil),
          notes: body.notes?.trim() || null,
          clientNotes: body.clientNotes?.trim() || null,
        },
      });
    });

    await logActivity({
      type: "note",
      description: `Created estimate ${estimate.estimateNumber}`,
      contactId: estimate.contactId ?? undefined,
      opportunityId: estimate.opportunityId ?? undefined,
    });

    // PostHog: estimate funnel "generated" step. Pairs with ESTIMATE_SENT,
    // PUBLIC_ESTIMATE_VIEWED, ESTIMATE_ACCEPTED downstream.
    trackServerEvent(
      Events.ESTIMATE_GENERATED,
      { distinctId: user.id, tenantId: user.tenantId },
      {
        estimateId: estimate.id,
        estimateTotalCents: estimate.totalCents,
        userRole: user.role,
      },
    );
    trackServerEvent("workspace_estimate_created", { distinctId: user.tenantId });

    // PE seam (C2): donor dollar contract on the created row too.
    return NextResponse.json(toEstimateDollars(estimate), { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/estimates" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
