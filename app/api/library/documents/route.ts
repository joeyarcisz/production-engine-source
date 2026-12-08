import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  COMPANY_DOCUMENT_CATEGORIES,
  COMPANY_DOCUMENT_MAX_HTML_BYTES,
  COMPANY_DOCUMENT_SLUG_RE,
  sanitizeCompanyDocumentHtml,
} from "@/lib/company-documents";
import { zodMessage } from "@/lib/zod-message";

const createSchema = z.object({
  slug: z.string().trim().max(120).regex(COMPANY_DOCUMENT_SLUG_RE),
  title: z.string().trim().min(1).max(240),
  category: z.enum(COMPANY_DOCUMENT_CATEGORIES).default("General"),
  description: z.string().trim().max(2_000).nullable().optional(),
  html: z.string().min(1),
  sortOrder: z.number().int().min(-10_000).max(10_000).default(0),
});

async function GETInner() {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const documents = await prisma.companyDocument.findMany({
    where: { deletedAt: null },
    select: {
      id: true, slug: true, title: true, category: true, description: true,
      sortOrder: true, createdAt: true, updatedAt: true,
      _count: { select: { shares: true } },
    },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
  });
  return NextResponse.json({ documents });
}

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error, "Invalid document") }, { status: 400 });
  if (Buffer.byteLength(parsed.data.html, "utf8") > COMPANY_DOCUMENT_MAX_HTML_BYTES) {
    return NextResponse.json({ error: "HTML exceeds the 2 MB import limit" }, { status: 413 });
  }
  const existing = await prisma.companyDocument.findFirst({ where: { slug: parsed.data.slug }, select: { id: true } });
  if (existing) return NextResponse.json({ error: "A document with this slug already exists" }, { status: 409 });
  const document = await prisma.companyDocument.create({
    data: {
      tenantId: auth.tenantId,
      ...parsed.data,
      description: parsed.data.description || null,
      html: sanitizeCompanyDocumentHtml(parsed.data.html),
    },
    select: { id: true, slug: true, title: true, category: true, description: true, sortOrder: true, createdAt: true, updatedAt: true },
  });
  return NextResponse.json({ document }, { status: 201 });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
