import { NextResponse } from "next/server";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth; const { id: projectId } = await params; const denied = await assertProjectTenant(projectId, auth.tenantId); if (denied) return denied;
  const [quotes, commitments, purchaseOrders, invoices] = await Promise.all([
    prisma.vendorQuote.findMany({ where: { projectId, status: { in: ["draft", "open", "accepted"] } }, include: { vendor: { select: { id: true, name: true } } }, orderBy: { updatedAt: "desc" }, take: 50 }),
    prisma.vendorCommitment.findMany({ where: { projectId, status: { in: ["booked", "active"] } }, include: { vendor: { select: { id: true, name: true } } }, orderBy: { updatedAt: "desc" }, take: 50 }),
    prisma.purchaseOrder.findMany({ where: { projectId, status: { in: ["issued", "partially_invoiced"] } }, include: { commitment: { include: { vendor: { select: { id: true, name: true } } } } }, orderBy: { issuedAt: "desc" }, take: 50 }),
    prisma.vendorInvoice.findMany({ where: { purchaseOrder: { projectId } }, include: { vendor: { select: { id: true, name: true } }, paymentStatuses: { orderBy: { updatedAt: "desc" }, take: 1 } }, orderBy: { invoiceDate: "desc" }, take: 50 }),
  ]);
  return NextResponse.json({ quotes: quotes.map((row) => ({ ...row, description: row.notes ?? row.quoteNumber ?? "Vendor quote", subtotal: row.subtotalCents / 100 })), commitments: commitments.map((row) => ({ ...row, rate: row.rateCents == null ? null : row.rateCents / 100 })), purchaseOrders: purchaseOrders.map((row) => ({ ...row, amount: row.amountCents / 100 })), invoices: invoices.map((row) => ({ ...row, amount: row.amountCents / 100, paymentStatus: row.paymentStatuses[0] ?? null })) });
}
export const GET = withTenantRoute(GET_inner);
