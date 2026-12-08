import Link from "next/link";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { getPageTenant } from "@/lib/app-auth";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";
export const metadata = { title: "Company files · Production Engine" };

export default async function LibraryPage() {
  const page = await getPageTenant();
  if (!page) return <AdminPaperPage width="standard"><Link href="/sign-in" className="text-white underline">Sign in</Link></AdminPaperPage>;

  const documents = await withTenant(
    { ...page.ctx },
    () => prisma.companyDocument.findMany({
      where: { tenantId: page.ctx.tenantId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
      select: { id: true, title: true, category: true, description: true, updatedAt: true, _count: { select: { shares: true } } },
    }),
  );

  return <AdminPaperPage width="standard">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
      <p className="text-xs uppercase tracking-[.24em] text-muted">Files</p>
      <h1 className="mt-1 text-3xl font-semibold text-white">Company files</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-chrome">Reusable capabilities, proposal, scope, and company documents. Each client share creates a secure, revocable link.</p>
      </div>
      <Link href="/app/library/new" className="rounded-md bg-white px-4 py-2 text-sm font-semibold text-black">Add document</Link>
    </header>
    {documents.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{documents.map((document) => <Link key={document.id} href={`/app/library/${document.id}`} className="group flex min-h-44 flex-col rounded-lg border border-white/10 bg-white/[.025] p-5 transition hover:border-white/25 hover:bg-white/[.04]">
      <span className="text-[10px] font-semibold uppercase tracking-[.18em] text-muted">{document.category}</span>
      <h2 className="mt-2 text-lg font-semibold text-white group-hover:underline">{document.title}</h2>
      {document.description ? <p className="mt-2 line-clamp-3 text-sm leading-6 text-chrome">{document.description}</p> : null}
      <span className="mt-auto pt-5 text-xs text-muted">{document._count.shares} {document._count.shares === 1 ? "client link" : "client links"} · updated {document.updatedAt.toLocaleDateString()}</span>
    </Link>)}</div> : <EmptyState
      title="No company documents yet."
      detail="Company files hold the writing you reuse across pitches instead of rebuilding it per client: capabilities decks, scope and process explainers, standard terms. Each document can be shared to a client as its own link, and every link stays revocable and counted on the card here."
      action={{ label: "Add your first document", href: "/app/library/new" }}
    />}
  </AdminPaperPage>;
}
