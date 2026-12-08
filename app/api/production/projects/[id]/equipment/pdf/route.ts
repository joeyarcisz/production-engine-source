import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { generateEquipmentPDF } from "@/lib/equipment-pdf";
import { withTenantRoute } from "@/lib/route-tenant";

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const ownershipError = await assertProjectTenant(id, auth.tenantId);
  if (ownershipError) return ownershipError;
  const pdf = await generateEquipmentPDF(id);
  if (!pdf) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(Buffer.from(pdf.buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${pdf.filename}"`,
    },
  });
}

export const GET = withTenantRoute(GETInner);
