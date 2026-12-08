import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  authorizeRequest,
  assertProjectTenant,
  getSessionUserFromRequest,
} from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { assertDprWritable } from "@/lib/dpr-lock";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { dollarsToCents } from "@/lib/money";
import { formatZodError } from "@/lib/validations";
import { writeCommitmentLedgerEntry } from "@/lib/commitment-ledger";

const HOT_COST_CATEGORIES = [
  "overtime",
  "meal_penalty",
  "extra_day_player",
  "extra_gear",
  "weather_related",
  "safety_related",
  "creative_add",
  "other",
] as const;

const CreateSchema = z.object({
  projectId: z.string().min(1),
  dprId: z.string().optional(),
  category: z.enum(HOT_COST_CATEGORIES),
  department: z.string().optional(),
  label: z.string().min(1),
  amount: z.number().positive(),
  notes: z.string().optional(),
});

/**
 * PE seam (C2): the wire format stays donor-verbatim (`amount` in dollars);
 * the twin column is integer cents. Convert exactly once at this boundary.
 */
function toWire<T extends { amountCents: number }>(entry: T) {
  const { amountCents, ...rest } = entry;
  return { ...rest, amount: amountCents / 100 };
}

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  // PE seam: session from the request cookie (donor admin-token cookie dance removed).
  const session = await getSessionUserFromRequest();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = CreateSchema.parse(await request.json());
    const ownershipError = await assertProjectTenant(
      body.projectId,
      session.tenantId,
    );
    if (ownershipError) return ownershipError;

    // A hot cost on a wrapped report would mirror onto the budget but miss
    // the one actualization pass, which runs at wrap. Refuse it.
    const closedError = await refuseIfProjectClosed(
      body.projectId,
      "log a hot cost",
    );
    if (closedError) return closedError;

    const lockError = await assertDprWritable(
      body.dprId,
      session.tenantId,
      body.projectId,
    );
    if (lockError) return lockError;

    const hotCost = await prisma.$transaction(async (tx) => {
      const created = await tx.hotCostEntry.create({
        data: {
          // tenantId set from session and re-stamped by the Prisma extension
          // as defense-in-depth.
          tenantId: session.tenantId,
          projectId: body.projectId,
          dprId: body.dprId ?? null,
          category: body.category,
          department: body.department ?? null,
          label: body.label,
          // PE seam (C2): donor dollars -> integer cents, exactly once.
          amountCents: dollarsToCents(body.amount),
          notes: body.notes ?? null,
        },
        include: {
          dpr: { select: { id: true, shootDate: true, status: true } },
        },
      });
      const ledger = await writeCommitmentLedgerEntry(
        {
          projectId: body.projectId,
          sourceType: "hot_cost",
          sourceId: created.id,
          lifecycleStage: "committed",
          department: body.department ?? null,
          label: body.label,
          amountCents: created.amountCents,
          currency: created.currency,
          occurredAt: created.occurredAt,
          metadata: { category: body.category, dprId: body.dprId ?? null },
        },
        tx,
      );
      return tx.hotCostEntry.update({
        where: { id: created.id },
        data: { ledgerEntryId: ledger.id },
        include: {
          dpr: { select: { id: true, shootDate: true, status: true } },
        },
      });
    });

    try {
      await logActivity({
        type: "created",
        description: `Logged hot cost: ${body.label}`,
        projectId: body.projectId,
        metadata: {
          action: "create_hot_cost",
          hotCostId: hotCost.id,
          category: body.category,
          amount: body.amount,
        },
      });
    } catch (actErr) {
      logError({ route: "POST /api/shoot/hot-costs (activity)" }, actErr);
    }

    return NextResponse.json(toWire(hotCost), { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      return NextResponse.json(
        { error: "A hot cost with a conflicting unique field already exists" },
        { status: 409 },
      );
    }
    logError({ route: "POST /api/shoot/hot-costs" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const dprId = url.searchParams.get("dprId") ?? undefined;
  const category = url.searchParams.get("category") ?? undefined;
  const approvedParam = url.searchParams.get("approved");
  const since = url.searchParams.get("since") ?? undefined;

  const approvedFilter =
    approvedParam === "true"
      ? true
      : approvedParam === "false"
        ? false
        : undefined;

  try {
    const entries = await prisma.hotCostEntry.findMany({
      where: {
        // Archive filter when scanning cross-project; when a projectId is
        // provided, the caller has already picked the project so archive
        // filtering isn't needed.
        ...(projectId ? { projectId } : { project: { deletedAt: null } }),
        ...(dprId ? { dprId } : {}),
        ...(category
          ? { category: category as (typeof HOT_COST_CATEGORIES)[number] }
          : {}),
        ...(approvedFilter !== undefined ? { approved: approvedFilter } : {}),
        ...(since ? { occurredAt: { gte: new Date(since) } } : {}),
      },
      include: {
        dpr: { select: { id: true, shootDate: true, status: true } },
        commitmentLedgerEntries: {
          where: { lifecycleStage: { not: "voided" } },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
      orderBy: { occurredAt: "desc" },
      take: 200,
    });
    // PE seam (C2): cents -> donor-shape dollars once at the boundary.
    return NextResponse.json(entries.map(toWire));
  } catch (error) {
    logError({ route: "GET /api/shoot/hot-costs" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);
