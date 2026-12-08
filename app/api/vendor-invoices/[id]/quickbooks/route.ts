import { NextResponse } from "next/server";
import { z } from "zod";

import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  refreshVendorBillPaymentStatus,
  syncVendorInvoiceToQB,
  voidVendorBillInQB,
} from "@/lib/quickbooks-sync";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

const schema = z.object({ action: z.enum(["push", "void", "refresh"]) });

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Push a vendor invoice to QuickBooks as a Bill, delete that Bill, or pull the
 * Bill's paid status back. Same shape as the crew-bill mirror
 * (app/api/admin/quickbooks/sync), scoped to one vendor invoice so the
 * "Send to QuickBooks" button on the purchase order page has a route of its
 * own rather than shoehorning a VendorInvoice id into the crew_bill entity
 * type the admin dashboard uses.
 */
async function POSTInner(request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  }

  const invoice = await prisma.vendorInvoice.findFirst({
    where: { id },
    select: { id: true, qbBillId: true },
  });
  if (!invoice) {
    return NextResponse.json({ error: "Vendor invoice not found" }, { status: 404 });
  }

  try {
    if (parsed.data.action === "push") {
      const result = await syncVendorInvoiceToQB(id);
      return NextResponse.json(result, { status: result.success ? 200 : 422 });
    }

    if (parsed.data.action === "void") {
      if (!invoice.qbBillId) {
        return NextResponse.json({ error: "This invoice has not been sent to QuickBooks" }, { status: 409 });
      }
      const result = await voidVendorBillInQB(invoice.qbBillId, id);
      if (result.success) {
        await prisma.vendorInvoice.update({
          where: { id },
          data: { qbBillId: null, qbBillSyncStatus: "voided", qbSyncError: null },
        });
      }
      return NextResponse.json(result, { status: result.success ? 200 : 422 });
    }

    // refresh
    if (!invoice.qbBillId) {
      return NextResponse.json({ error: "This invoice has not been sent to QuickBooks" }, { status: 409 });
    }
    const result = await refreshVendorBillPaymentStatus(id);
    return NextResponse.json(result, { status: result.success ? 200 : 422 });
  } catch (error) {
    logError({ route: "POST /api/vendor-invoices/[id]/quickbooks", action: parsed.data.action }, error);
    return NextResponse.json({ error: "QuickBooks sync failed" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
