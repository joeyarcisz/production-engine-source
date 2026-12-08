import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { ensureDefaultDocumentTemplates } from "@/lib/document-templates";

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  await ensureDefaultDocumentTemplates();
  const slug = new URL(request.url).searchParams.get("slug");
  const templates = await prisma.documentTemplate.findMany({
    where: slug ? { slug } : undefined,
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  return NextResponse.json(templates);
}

export const GET = withTenantRoute(GETInner);
