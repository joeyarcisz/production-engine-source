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

const updateSchema = z.object({
  slug: z.string().trim().max(120).regex(COMPANY_DOCUMENT_SLUG_RE).optional(),
  title: z.string().trim().min(1).max(240).optional(),
  category: z.enum(COMPANY_DOCUMENT_CATEGORIES).optional(),
  description: z.string().trim().max(2_000).nullable().optional(),
  html: z.string().min(1).optional(),
  sortOrder: z.number().int().min(-10_000).max(10_000).optional(),
}).strict();

type Context = { params: Promise<{ id: string }> };

async function GETInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const document = await prisma.companyDocument.findFirst({
    where: { id, deletedAt: null },
    include: { shares: { orderBy: { createdAt: "desc" } } },
  });
  return document ? NextResponse.json({ document }) : NextResponse.json({ error: "Document not found" }, { status: 404 });
}

async function PATCHInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) return NextResponse.json({ error: parsed.success ? "No changes supplied" : zodMessage(parsed.error) }, { status: 400 });
  if (parsed.data.html && Buffer.byteLength(parsed.data.html, "utf8") > COMPANY_DOCUMENT_MAX_HTML_BYTES) return NextResponse.json({ error: "HTML exceeds the 2 MB import limit" }, { status: 413 });
  const owned = await prisma.companyDocument.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  if (parsed.data.slug) {
    const duplicate = await prisma.companyDocument.findFirst({ where: { slug: parsed.data.slug, id: { not: id } }, select: { id: true } });
    if (duplicate) return NextResponse.json({ error: "A document with this slug already exists" }, { status: 409 });
  }
  const document = await prisma.companyDocument.update({
    where: { id },
    data: {
      ...parsed.data,
      ...(parsed.data.html ? { html: sanitizeCompanyDocumentHtml(parsed.data.html) } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description || null } : {}),
    },
  });
  return NextResponse.json({ document });
}

async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const owned = await prisma.companyDocument.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  await prisma.$transaction([
    prisma.companyDocumentShare.updateMany({ where: { companyDocumentId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.companyDocument.update({ where: { id }, data: { deletedAt: new Date() } }),
  ]);
  return NextResponse.json({ deleted: true });
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
