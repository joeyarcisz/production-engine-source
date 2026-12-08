import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { formatZodError } from "@/lib/validations";
import { Prisma } from "@prisma/client";
import {
  assertIssuedBillingMilestonesPreserved,
  BillingScheduleError,
  parseBillingSchedule,
} from "@/lib/billing-schedule";
import { budgetBaselineIsLocked } from "@/lib/estimate-budget";
import { logError } from "@/lib/logger";
import { deleteProjectBudgetByProjectId } from "@/lib/project-budget-delete";

const percent = z.number().finite().min(0).max(1_000);
const cents = z.number().int().min(0).max(1_000_000_000);
const Header = z.object({
  notes: z.string().trim().max(5_000).nullable().optional(),
  contingencyPercent: percent.optional(),
  insurancePercent: percent.optional(),
  productionFeePercent: percent.optional(),
  contractedBaseCents: cents.nullable().optional(),
  agencyFeePercent: percent.nullable().optional(),
  agencyFeeCents: cents.nullable().optional(),
  internalBudgetCents: cents.nullable().optional(),
  marginTargetPercent: percent.nullable().optional(),
  billingTermsJson: z.unknown().nullable().optional(),
});

function dataFrom(body: z.infer<typeof Header>) {
  return {
    ...(body.notes !== undefined ? { notes: body.notes } : {}),
    ...(body.contingencyPercent !== undefined ? { contingencyBps: Math.round(body.contingencyPercent * 100) } : {}),
    ...(body.insurancePercent !== undefined ? { insuranceBps: Math.round(body.insurancePercent * 100) } : {}),
    ...(body.productionFeePercent !== undefined ? { productionFeeBps: Math.round(body.productionFeePercent * 100) } : {}),
    ...(body.contractedBaseCents !== undefined ? { contractedBaseCents: body.contractedBaseCents } : {}),
    ...(body.agencyFeePercent !== undefined ? { agencyFeeBps: body.agencyFeePercent === null ? null : Math.round(body.agencyFeePercent * 100) } : {}),
    ...(body.agencyFeeCents !== undefined ? { agencyFeeCents: body.agencyFeeCents } : {}),
    ...(body.internalBudgetCents !== undefined ? { internalBudgetCents: body.internalBudgetCents } : {}),
    ...(body.marginTargetPercent !== undefined ? { marginTargetBps: body.marginTargetPercent === null ? null : Math.round(body.marginTargetPercent * 100) } : {}),
    ...(body.billingTermsJson !== undefined
      ? {
          billingTermsJson:
            body.billingTermsJson === null
              ? Prisma.JsonNull
              : parseBillingSchedule(body.billingTermsJson),
        }
      : {}),
  };
}

type BudgetLineWireSource = { unitRateCents: number; overtimeRateCents: number; markupBps: number; actualCents: number | null; quantity: unknown; days: unknown; overtimeHours: unknown };
function lineWire<T extends BudgetLineWireSource>(row: T) { return { ...row, rate: row.unitRateCents / 100, quantity: Number(row.quantity), days: Number(row.days), otRate: row.overtimeRateCents / 100, otHours: Number(row.overtimeHours), markupPercent: row.markupBps / 100, actual: row.actualCents == null ? null : row.actualCents / 100 }; }
function wire<T extends { contingencyBps: number; insuranceBps: number; productionFeeBps: number; agencyFeeBps: number | null; marginTargetBps: number | null; lineItems?: BudgetLineWireSource[] }>(row: T) {
  return { ...row, contingencyPercent: row.contingencyBps / 100, insurancePercent: row.insuranceBps / 100, productionFeePercent: row.productionFeeBps / 100, agencyFeePercent: row.agencyFeeBps === null ? null : row.agencyFeeBps / 100, marginTargetPercent: row.marginTargetBps === null ? null : row.marginTargetBps / 100, ...(row.lineItems ? { lineItems: row.lineItems.map(lineWire) } : {}) };
}

async function GET_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest(); if (authError) return authError;
  const { id } = await params;
  const [budget, changeOrders, project, deliverables, creatorPackages, rightsWindows, commitmentEntries, revenueEntries, fundingStatus, clientInvoices, vendorQuotes, actualizationEntries, commitmentTotals, revenueTotals] = await Promise.all([
    prisma.projectBudget.findFirst({ where: { projectId: id }, include: { lineItems: { orderBy: [{ category: "asc" }, { sortOrder: "asc" }] } } }),
    prisma.changeOrder.findMany({ where: { projectId: id }, select: { id: true, status: true, clientPriceDeltaCents: true } }),
    prisma.project.findFirst({ where: { id }, select: { id: true, tenantId: true, name: true, clientName: true, projectType: true, phase: true, status: true, startDate: true, endDate: true, budgetLowCents: true, budgetHighCents: true, deliverableNotes: true, producer: true, agency: true, poNumber: true } }),
    prisma.deliverable.findMany({ where: { projectId: id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { rightsWindows: { orderBy: { endsAt: "asc" } }, versions: { orderBy: { versionNumber: "desc" }, take: 1, select: { versionNumber: true } }, _count: { select: { versionVariants: true } } } }),
    prisma.projectCast.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, include: { castMember: { select: { id: true, name: true, email: true, photoUrl: true, instagramHandle: true, tiktokHandle: true, youtubeHandle: true, primaryPlatform: true, influencerTier: true, followerCount: true, engagementRate: true, contentNiche: true } }, deliverables: { orderBy: { createdAt: "desc" } } } }),
    prisma.rightsWindow.findMany({ where: { projectId: id }, include: { deliverable: { select: { id: true, title: true, platform: true } } }, orderBy: { endsAt: "asc" } }),
    prisma.commitmentLedgerEntry.findMany({ where: { projectId: id, voidedAt: null }, orderBy: { occurredAt: "desc" }, take: 200 }),
    prisma.revenueLedgerEntry.findMany({ where: { projectId: id, voidedAt: null }, orderBy: { occurredAt: "desc" }, take: 200 }),
    prisma.fundingStatus.findFirst({ where: { projectId: id }, include: { milestones: { orderBy: { dueDate: "asc" } } } }),
    prisma.clientInvoice.findMany({ where: { projectId: id, voidedAt: null }, select: { id: true, number: true, status: true, totalCents: true, currency: true, issuedAt: true, dueAt: true, paidAt: true }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.vendorQuote.findMany({ where: { projectId: id }, include: { vendor: { select: { id: true, name: true } }, lineItems: { orderBy: { sortOrder: "asc" } } }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.actualizationEntry.findMany({ where: { projectId: id }, orderBy: { createdAt: "desc" }, take: 200 }),
    // The two ledger lists above are windows for display. Committed, actual
    // and received totals, and the per-category variance rows, are summed
    // from these unbounded aggregates so the numbers describe the project,
    // not its 200 most recent entries.
    prisma.commitmentLedgerEntry.groupBy({ by: ["department", "lifecycleStage"], where: { projectId: id, voidedAt: null }, _sum: { amountCents: true } }),
    prisma.revenueLedgerEntry.groupBy({ by: ["lifecycleStage"], where: { projectId: id, voidedAt: null }, _sum: { amountCents: true } }),
  ]);
  if (!budget) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const burden = project ? await prisma.burdenProfile.findFirst({ where: { tenantId: project.tenantId } }) : null;
  const burdenProfile = burden ? { enabled: burden.enabled, payrollFringePercent: burden.payrollFringeBps / 100, workersCompPercent: burden.workersCompBps / 100, healthWelfarePercent: burden.healthWelfareBps / 100 } : null;
  const projectWire = project ? { ...project, title: project.name, budgetLow: project.budgetLowCents == null ? null : project.budgetLowCents / 100, budgetHigh: project.budgetHighCents == null ? null : project.budgetHighCents / 100 } : null;
  const fundingWire = fundingStatus ? { ...fundingStatus, depositAmount: fundingStatus.depositAmountCents == null ? null : fundingStatus.depositAmountCents / 100, milestones: fundingStatus.milestones.map((row) => ({ ...row, amount: row.amountCents == null ? null : row.amountCents / 100 })) } : null;
  return NextResponse.json({ ...wire(budget), changeOrders, burdenProfile, commandCenter: { project: projectWire, deliverables, creatorPackages, rightsWindows, commitmentEntries: commitmentEntries.map((row) => ({ ...row, amount: row.amountCents / 100 })), revenueEntries, ledgerTotals: { commitments: commitmentTotals.map((row) => ({ department: row.department, lifecycleStage: row.lifecycleStage, amount: (row._sum.amountCents ?? 0) / 100 })), revenue: revenueTotals.map((row) => ({ lifecycleStage: row.lifecycleStage, amountCents: row._sum.amountCents ?? 0 })) }, fundingStatus: fundingWire, clientInvoices, vendorQuotes: vendorQuotes.map((row) => ({ ...row, description: row.notes ?? row.quoteNumber ?? "Vendor quote", subtotal: row.subtotalCents / 100 })), actualizationEntries: actualizationEntries.map((row) => ({ ...row, estimateAmount: row.estimateCents / 100, actualAmount: row.actualCents / 100, variance: row.varianceCents / 100 })) } });
}

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest(); if (authError) return authError;
  const { id } = await params;
  const parsed = Header.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });
  const project = await prisma.project.findFirst({ where: { id }, select: { id: true } });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  if (await prisma.projectBudget.findFirst({ where: { projectId: id }, select: { id: true } })) return NextResponse.json({ error: "Budget already exists" }, { status: 409 });
  try {
    const budget = await prisma.projectBudget.create({ data: { tenantId: requireTenant().tenantId, projectId: id, ...dataFrom(parsed.data) }, include: { lineItems: true } });
    return NextResponse.json(wire(budget), { status: 201 });
  } catch (error) {
    if (error instanceof BillingScheduleError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 400 });
    }
    throw error;
  }
}

async function PATCH_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest(); if (authError) return authError;
  const { id } = await params;
  const parsed = Header.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });
  const existing = await prisma.projectBudget.findFirst({
    where: { projectId: id },
    select: {
      id: true,
      contractedBaseCents: true,
      billingTermsJson: true,
      acceptedEstimateId: true,
      baselineLockedAt: true,
    },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (
    budgetBaselineIsLocked(existing) &&
    parsed.data.contractedBaseCents !== undefined
  ) {
    return NextResponse.json(
      { error: "Accepted budget baseline is locked; approve a revised estimate to change contracted value" },
      { status: 409 },
    );
  }
  try {
    if (parsed.data.billingTermsJson !== undefined) {
      const issuedMilestones = await prisma.clientInvoice.findMany({
        where: {
          projectId: id,
          billingMilestoneKey: { not: null },
          voidedAt: null,
        },
        select: { billingMilestoneKey: true, subtotalCents: true },
      });
      if (issuedMilestones.length > 0) {
        if (
          parsed.data.billingTermsJson === null ||
          !existing.contractedBaseCents
        ) {
          return NextResponse.json(
            { error: "A billing schedule with issued milestones cannot be removed" },
            { status: 409 },
          );
        }
        assertIssuedBillingMilestonesPreserved({
          storedSchedule: existing.billingTermsJson,
          nextSchedule: parsed.data.billingTermsJson,
          acceptedBaseCents: existing.contractedBaseCents,
          issuedMilestones,
        });
      }
    }
    const budget = await prisma.projectBudget.update({ where: { id: existing.id }, data: dataFrom(parsed.data), include: { lineItems: { orderBy: [{ category: "asc" }, { sortOrder: "asc" }] } } });
    return NextResponse.json(wire(budget));
  } catch (error) {
    if (error instanceof BillingScheduleError) {
      const status = error.code.startsWith("issued_milestone_") ? 409 : 400;
      return NextResponse.json({ error: error.message, code: error.code }, { status });
    }
    throw error;
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const deleted = await deleteProjectBudgetByProjectId(id);
    if (!deleted) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/budget" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
