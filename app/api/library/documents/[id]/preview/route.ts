import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  COMPANY_DOCUMENT_HTML_HEADERS,
  sanitizeCompanyDocumentHtml,
} from "@/lib/company-documents";
import { withLocalDocumentFonts } from "@/lib/document-local-fonts";

export const dynamic = "force-dynamic";

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const document = await prisma.companyDocument.findFirst({
    where: { id, deletedAt: null },
    select: { html: true },
  });
  if (!document) return new NextResponse("Not found", { status: 404, headers: COMPANY_DOCUMENT_HTML_HEADERS });
  // The producer's preview must show the same typography the client gets,
  // or a document approved here renders differently on the share link.
  const html = withLocalDocumentFonts(sanitizeCompanyDocumentHtml(document.html));
  return new NextResponse(html, {
    status: 200,
    headers: COMPANY_DOCUMENT_HTML_HEADERS,
  });
}

export const GET = withTenantRoute(GETInner);
