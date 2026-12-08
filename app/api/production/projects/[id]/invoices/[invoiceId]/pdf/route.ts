import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { generateClientInvoicePDF } from "@/lib/client-invoice-pdf";
import { withTenantRoute } from "@/lib/route-tenant";

/**
 * Download the client-facing invoice PDF. Mirrors the equipment-manifest PDF
 * route (app/api/production/projects/[id]/equipment/pdf/route.ts): tenant
 * scope, then project ownership, then render.
 */
async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string; invoiceId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, invoiceId } = await params;
  const ownershipError = await assertProjectTenant(id, auth.tenantId);
  if (ownershipError) return ownershipError;
  const pdf = await generateClientInvoicePDF(id, invoiceId);
  if (!pdf)
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  return new NextResponse(Buffer.from(pdf.buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${pdf.filename}"`,
    },
  });
}

export const GET = withTenantRoute(GETInner);
