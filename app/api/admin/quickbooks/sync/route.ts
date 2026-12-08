import { NextResponse } from "next/server"; import { z } from "zod"; import { requireAdminUser } from "@/lib/admin-auth"; import { refreshClientInvoicePaymentStatus, syncClientInvoiceDocumentToQB, syncClientInvoiceToQuickBooks, syncCrewInvoiceToQB, syncCrewVendorToQB, syncVendorInvoiceToQB, syncVendorToQB } from "@/lib/quickbooks-sync"; import { withTenantRoute } from "@/lib/route-tenant";
const schema = z.object({ entityType: z.enum(["client_invoice", "client_invoice_document", "crew_bill", "crew_vendor", "vendor_bill", "vendor", "payment_check"]), entityId: z.string().min(1) });
async function POSTInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true }); if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json()); if (!parsed.success) return NextResponse.json({ error: "A native client invoice, crew invoice, crew member, vendor invoice, or vendor is required" }, { status: 400 });
  const { entityType, entityId } = parsed.data;
  // Crew invoices mirror as vendor Bills and crew members as Vendors, the
  // donor's crew_bill / crew_vendor pair. Vendor invoices (VendorInvoice) and
  // Vendors are the same shape one hop out (vendor_bill / vendor). The
  // document page's Mirror button sends crew_bill; the sync dashboard's Retry
  // sends whatever the failed log row carried.
  // The document page's Mirror button sends client_invoice_document, the
  // donor's name for a Document-backed invoice: the custom invoice the
  // Invoicing tab and the Money page open, and the only invoice a producer
  // can write before the project has a contract value. It mirrors as its own
  // QuickBooks invoice; the project invoice keeps its own path.
  const result =
    entityType === "crew_bill" ? await syncCrewInvoiceToQB(entityId)
    : entityType === "crew_vendor" ? await syncCrewVendorToQB(entityId)
    : entityType === "vendor_bill" ? await syncVendorInvoiceToQB(entityId)
    : entityType === "vendor" ? await syncVendorToQB(entityId)
    : entityType === "payment_check" ? await refreshClientInvoicePaymentStatus(entityId)
    : entityType === "client_invoice_document" ? await syncClientInvoiceDocumentToQB(entityId)
    : await syncClientInvoiceToQuickBooks(entityId);
  return NextResponse.json(result, { status: result.success ? 200 : 422 });
}
export const POST = withTenantRoute(POSTInner);
