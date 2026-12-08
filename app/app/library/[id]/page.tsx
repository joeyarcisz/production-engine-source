import Link from "next/link";
import { notFound } from "next/navigation";
import LibraryDocumentManager, { type LibraryShareStatus } from "@/components/library/LibraryDocumentManager";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { getPageTenant } from "@/lib/app-auth";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";
export const metadata = { title: "Library document · Production Engine" };

function statusOf(share: { revokedAt: Date | null; expiresAt: Date | null }): LibraryShareStatus {
  if (share.revokedAt) return "revoked";
  if (share.expiresAt && share.expiresAt.getTime() <= Date.now()) return "expired";
  return "active";
}

export default async function LibraryDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const page = await getPageTenant();
  if (!page) return <AdminPaperPage width="wide"><Link href="/sign-in" className="text-white underline">Sign in</Link></AdminPaperPage>;
  const { id } = await params;
  const document = await withTenant(
    { ...page.ctx },
    () => prisma.companyDocument.findFirst({
      where: { id, tenantId: page.ctx.tenantId, deletedAt: null },
      include: { shares: { where: { tenantId: page.ctx.tenantId }, orderBy: { createdAt: "desc" } } },
    }),
  );
  if (!document) notFound();

  const shares = document.shares.map((share) => ({
    id: share.id,
    token: share.token,
    label: share.label,
    recipientName: share.recipientName,
    recipientEmail: share.recipientEmail,
    status: statusOf(share),
    viewCount: share.viewCount,
    lastViewedAt: share.lastViewedAt?.toISOString() ?? null,
    lastEmailSentAt: share.lastEmailSentAt?.toISOString() ?? null,
    expiresAt: share.expiresAt?.toISOString() ?? null,
    createdAt: share.createdAt.toISOString(),
  }));

  return <AdminPaperPage width="wide">
    <header>
      <Link href="/app/library" className="text-xs uppercase tracking-[.18em] text-muted hover:text-white">← All library documents</Link>
      <p className="mt-5 text-xs uppercase tracking-[.24em] text-muted">{document.category}</p>
      <h1 className="mt-1 text-3xl font-semibold text-white">{document.title}</h1>
      {document.description ? <p className="mt-2 max-w-3xl text-sm leading-6 text-chrome">{document.description}</p> : null}
    </header>

    <LibraryDocumentManager documentId={document.id} initialShares={shares} />

    <section className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xs font-semibold uppercase tracking-[.18em] text-muted">Preview</h2>
        <Link href={`/api/library/documents/${document.id}/preview`} target="_blank" rel="noopener noreferrer" className="text-xs text-chrome hover:text-white">Open full preview ↗</Link>
      </div>
      <div className="overflow-auto rounded-lg border border-white/10 bg-black">
        <iframe title={`${document.title} preview`} src={`/api/library/documents/${document.id}/preview`} className="h-[700px] w-full border-0" style={{ minWidth: 920 }} />
      </div>
    </section>
  </AdminPaperPage>;
}
