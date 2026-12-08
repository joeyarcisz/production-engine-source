import type { VendorCommitmentStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { logActivity } from "@/lib/activity";
import { adminDateInputSchema, normalizeAdminDateInput } from "@/lib/admin-date-input";
import { requireAdminUser } from "@/lib/admin-auth";
import { reconcileCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { commitmentLedgerStage } from "@/lib/purchase-order-supersession";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

// nullable on every optional field: BookVendorForm sends an explicit null for a
// rate or a date the producer left blank, so a bare `.optional()` would answer
// a legitimate booking with a 400.
const CreateSchema = z.object({
  vendorId: z.string().min(1),
  projectId: z.string().min(1),
  description: z.string().trim().min(1),
  startDate: adminDateInputSchema.nullable().optional(),
  endDate: adminDateInputSchema.nullable().optional(),
  rateCents: z.number().int().nonnegative().nullable().optional(),
  currency: z.string().length(3).optional(),
  notes: z.string().nullable().optional(),
  // Only the two states a commitment can START in. `active`, `fulfilled` and
  // `cancelled` are transitions, and creating a row directly in one of them
  // would skip the ledger reconcile the status route runs on the way there.
  // Absent means `booked`, which is what every existing caller sends.
  status: z.enum(["proposed", "booked"]).optional(),
});

async function POSTInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const parsed = CreateSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }
  const body = parsed.data;
  try {
    const [project, vendor] = await Promise.all([
      prisma.project.findFirst({
        where: { id: body.projectId, deletedAt: null },
        select: { id: true, name: true },
      }),
      prisma.vendor.findFirst({
        where: { id: body.vendorId },
        select: { id: true, name: true, category: true },
      }),
    ]);
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    if (!vendor) {
      return NextResponse.json({ error: "Vendor not found" }, { status: 404 });
    }
    const commitment = await prisma.$transaction(async (tx) => {
      const created = await tx.vendorCommitment.create({
        data: {
          tenantId: auth.tenantId,
          vendorId: body.vendorId,
          projectId: body.projectId,
          description: body.description,
          startDate: normalizeAdminDateInput(body.startDate),
          endDate: normalizeAdminDateInput(body.endDate),
          rateCents: body.rateCents ?? null,
          currency: body.currency?.toUpperCase() ?? "USD",
          notes: body.notes ?? null,
          status: body.status ?? "booked",
        },
      });
      await reconcileCommitmentLedgerEntry(
        {
          projectId: created.projectId,
          sourceType: "vendor_commitment",
          sourceId: created.id,
          // Shared with the edit and restore paths: a row restored into a
          // different stage than the one that was voided moves money between
          // buckets nobody asked to move it between.
          lifecycleStage: commitmentLedgerStage(created.status),
          department: vendor.category,
          label:
            created.status === "proposed"
              ? `Proposed ${vendor.name}: ${created.description}`
              : `Committed ${vendor.name}: ${created.description}`,
          amountCents: created.rateCents ?? 0,
          currency: created.currency,
        },
        "Vendor commitment created",
        tx,
      );
      return { ...created, vendor, project };
    });
    try {
      await logActivity({
        type: "created",
        description:
          commitment.status === "proposed"
            ? "Proposed a vendor"
            : "Committed to vendor",
        projectId: body.projectId,
      });
    } catch (error) {
      logError({ route: "POST /api/vendor-commitments (activity)" }, error);
    }
    const { project: projectRow, ...row } = commitment;
    return NextResponse.json(
      { ...row, project: { id: projectRow.id, title: projectRow.name } },
      { status: 201 },
    );
  } catch (error) {
    logError({ route: "POST /api/vendor-commitments" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const url = new URL(request.url);
  const vendorId = url.searchParams.get("vendorId") ?? undefined;
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const status = url.searchParams.get("status") ?? undefined;
  try {
    const commitments = await prisma.vendorCommitment.findMany({
      where: {
        ...(vendorId ? { vendorId } : {}),
        ...(projectId ? { projectId } : {}),
        ...(status ? { status: status as VendorCommitmentStatus } : {}),
      },
      include: {
        vendor: { select: { id: true, name: true } },
        project: { select: { id: true, name: true } },
        _count: { select: { purchaseOrders: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    return NextResponse.json(
      commitments.map(({ project, ...row }) => ({
        ...row,
        project: { id: project.id, title: project.name },
      })),
    );
  } catch (error) {
    logError({ route: "GET /api/vendor-commitments" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
