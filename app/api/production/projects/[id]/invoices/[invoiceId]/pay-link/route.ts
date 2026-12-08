/**
 * The producer's control over an invoice's public pay link.
 *
 * POST mints or rotates it, DELETE stops it. Both sit under the project's
 * invoice, so they inherit the `production` section grant the sibling
 * payments and pdf routes already resolve to, and the invoice is loaded
 * through the projectId in the URL rather than by bare id: a tenant-scoped
 * read that also refuses an invoice belonging to a different project.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { mintPayLink, PayLinkError, revokePayLink } from "@/lib/client-invoice-pay";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

const postSchema = z.object({
  /** Days the link stays live. Omitted uses the 30-day default; null never expires. */
  expiresInDays: z.number().int().positive().max(365).nullable().optional(),
});

async function loadInvoice(projectId: string, invoiceId: string) {
  return prisma.clientInvoice.findFirst({
    where: { id: invoiceId, projectId },
    select: { id: true, number: true },
  });
}

function failure(route: string, error: unknown) {
  if (error instanceof PayLinkError) {
    return NextResponse.json({ error: error.message }, { status: error.httpStatus });
  }
  logError({ route }, error);
  return NextResponse.json({ error: "Server error" }, { status: 500 });
}

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string; invoiceId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, invoiceId } = await params;

  const parsed = postSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid expiry" }, { status: 400 });
  }

  const invoice = await loadInvoice(id, invoiceId);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  try {
    const days = parsed.data.expiresInDays;
    const link = await mintPayLink(invoice.id, {
      ...(days === undefined
        ? {}
        : {
            expiresAt:
              days === null ? null : new Date(Date.now() + days * 24 * 60 * 60 * 1000),
          }),
    });

    await logActivity({
      type: "stage_change",
      description: `Pay link issued for invoice ${invoice.number}`,
      projectId: id,
      metadata: { action: "invoice_pay_link_minted", invoiceId: invoice.id },
    }).catch((activityError) => {
      // The link exists and the producer is about to send it; an activity-log
      // failure must not read back as "the link could not be created".
      logError(
        { route: "POST .../pay-link (activity)" },
        activityError,
      );
    });

    return NextResponse.json(
      { url: link.url, expiresAt: link.expiresAt?.toISOString() ?? null },
      { status: 201 },
    );
  } catch (error) {
    return failure("POST /api/production/projects/[id]/invoices/[invoiceId]/pay-link", error);
  }
}

async function DELETEInner(
  _request: Request,
  { params }: { params: Promise<{ id: string; invoiceId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, invoiceId } = await params;

  const invoice = await loadInvoice(id, invoiceId);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  try {
    await revokePayLink(invoice.id);
    return NextResponse.json({ revoked: true });
  } catch (error) {
    return failure("DELETE /api/production/projects/[id]/invoices/[invoiceId]/pay-link", error);
  }
}

export const POST = withTenantRoute(POSTInner);
export const DELETE = withTenantRoute(DELETEInner);
