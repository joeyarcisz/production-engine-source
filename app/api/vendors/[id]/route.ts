import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { findVisibleVendor } from "@/lib/vendor-directory";
import { zodMessage } from "@/lib/zod-message";
import { TAX_CLASSIFICATION_VALUES } from "@/lib/tax-classification";

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    category: z.string().trim().max(100).nullable().optional(),
    categoryId: z.string().min(1).nullable().optional(),
    contactName: z.string().trim().max(200).nullable().optional(),
    email: z.string().email().nullable().optional(),
    phone: z.string().trim().max(50).nullable().optional(),
    website: z.string().url().nullable().optional(),
    address: z.string().trim().max(500).nullable().optional(),
    city: z.string().trim().max(200).nullable().optional(),
    hours: z.string().trim().max(500).nullable().optional(),
    notes: z.string().trim().max(10000).nullable().optional(),
    preferred: z.boolean().optional(),
    w9OnFile: z.boolean().optional(),
    taxClassification: z.enum(TAX_CLASSIFICATION_VALUES).nullable().optional(),
  })
  .strict();

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const vendor = await findVisibleVendor(id);
  return vendor
    ? NextResponse.json(vendor)
    : NextResponse.json({ error: "Vendor not found" }, { status: 404 });
}
async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = updateSchema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  const { id } = await params;
  const existing = await prisma.vendor.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!existing)
    return NextResponse.json({ error: "Vendor not found" }, { status: 404 });
  if (
    parsed.data.categoryId &&
    !(await prisma.vendorCategory.findFirst({
      where: { id: parsed.data.categoryId },
      select: { id: true },
    }))
  )
    return NextResponse.json(
      { error: "Vendor category not found" },
      { status: 404 },
    );
  return NextResponse.json(
    await prisma.vendor.update({ where: { id }, data: parsed.data }),
  );
}
/**
 * What a vendor is attached to, in the order a producer would want to hear it.
 *
 * The guard used to count quotes and contacts only, and the other five
 * relations split two ways, both wrong:
 *
 *   RESTRICT (commitments, invoices): the database refuses, Prisma raises,
 *   and the route answered 500 for a case it means to answer 409.
 *
 *   CASCADE (holds, bookings): the database obeys. Deleting a vendor with a
 *   booking on a shoot day deleted the BOOKING, silently, on a route whose
 *   stated contract is that a vendor with linked records cannot be deleted.
 *   That is the one worth reading twice: the schedule loses a row and nothing
 *   anywhere says why.
 *
 * Nothing called this route, which is why the hole was never opened. It has a
 * caller now (components/admin/VendorEditPanel.tsx), so the count is the full
 * set and the refusal names what is holding the record.
 */
const VENDOR_LINK_LABELS: Record<string, string> = {
  quotes: "quote",
  commitments: "commitment",
  invoices: "invoice",
  holds: "hold",
  bookings: "booking",
  vendorContacts: "contact",
  // A received W-9 is the tax record 1099 prep files from; it is not derived data.
  w9Requests: "W-9 request",
};

async function DELETEInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const existing = await prisma.vendor.findFirst({
    where: { id },
    select: {
      id: true,
      _count: {
        select: {
          quotes: true,
          commitments: true,
          invoices: true,
          holds: true,
          bookings: true,
          vendorContacts: true,
          w9Requests: true,
        },
      },
    },
  });
  if (!existing)
    return NextResponse.json({ error: "Vendor not found" }, { status: 404 });

  const linked = Object.entries(existing._count)
    .filter(([, count]) => count > 0)
    .map(([relation, count]) => {
      const label = VENDOR_LINK_LABELS[relation] ?? relation;
      return `${count} ${label}${count === 1 ? "" : "s"}`;
    });
  if (linked.length > 0) {
    return NextResponse.json(
      {
        error: `This vendor is attached to ${linked.join(", ")}. Deleting it would take those records with it, so the vendor stays. Detach or close them first.`,
      },
      { status: 409 },
    );
  }

  await prisma.vendor.delete({ where: { id } });
  return new NextResponse(null, { status: 204 });
}
export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
