import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import DocumentDetail from "@/components/documents/DocumentDetail";
import ProductionDocumentEditor from "@/components/documents/ProductionDocumentEditor";
import { getProductionDocumentTemplate } from "@/lib/production-document-library";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";

export const metadata: Metadata = {
  title: "Document Detail · Production Engine",
};
export const dynamic = "force-dynamic";

/**
 * DocumentDetail is a client component that fetches /api/documents/[id], so a
 * stale link rendered an empty paper page. Existence is resolved here instead.
 * Absent and another tenant's id are the same answer, because findFirst carries the
 * tenant filter, and both are 404.
 */
export default async function DocumentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Wrapped in an object so "record absent" cannot be mistaken for
  // runPageInTenantScope's "no session" null.
  const scoped = await runPageInTenantScope(async () => ({
    document: await prisma.document.findFirst({
      where: { id },
      select: { id: true, template: { select: { slug: true } } },
    }),
  }));
  if (!scoped) redirect("/sign-in");
  if (!scoped.document) notFound();
  const starter = getProductionDocumentTemplate(scoped.document.template.slug);
  if (starter) {
    return <ProductionDocumentEditor template={starter} documentId={id} />;
  }
  return (
    <AdminPaperPage width="standard">
      <DocumentDetail id={id} />
    </AdminPaperPage>
  );
}
