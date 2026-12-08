// GLM Admin clone (module 3, wave 4B): donor app/book-preview/[id]/page.tsx.
// Internal session-gated preview of the production book with rates/budget
// toggles. PE seam: donor gated on its admin session cookie; the twin runs
// the donor body inside runPageInTenantScope (null -> sign-in redirect).
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { ProductionBook } from "@/components/production-book/ProductionBook";
import { loadProjectForBookById } from "@/lib/production-book-loader";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Production Book",
  robots: { index: false, follow: false },
};

export default async function BookPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ rates?: string; budget?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const includeRates = sp.rates !== "0";
  const includeBudget = sp.budget !== "0";

  const page = await runPageInTenantScope(async () => {
    const project = await loadProjectForBookById(id);
    if (!project) notFound();

    return (
      <div className="min-h-screen bg-black">
        <div className="sticky top-0 z-30 bg-black/85 backdrop-blur border-b border-card-border">
          <div className="max-w-4xl mx-auto px-4 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Link
                href={`/app/production/projects/${id}`}
                className="font-heading uppercase tracking-[0.14em] text-[11px] text-muted hover:text-steel whitespace-nowrap"
              >
                &larr; Project
              </Link>
              <span className="text-muted">&middot;</span>
              <span className="font-heading uppercase tracking-[0.14em] text-[11px] text-steel truncate">
                Production Book
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-heading uppercase tracking-[0.1em]">
              <Link
                href={`?rates=${includeRates ? "0" : "1"}&budget=${includeBudget ? "1" : "0"}`}
                className={`px-2 py-1 border ${
                  includeRates
                    ? "border-steel text-white"
                    : "border-card-border text-muted"
                }`}
              >
                Rates
              </Link>
              <Link
                href={`?rates=${includeRates ? "1" : "0"}&budget=${includeBudget ? "0" : "1"}`}
                className={`px-2 py-1 border ${
                  includeBudget
                    ? "border-steel text-white"
                    : "border-card-border text-muted"
                }`}
              >
                Budget
              </Link>
            </div>
          </div>
        </div>

        <ProductionBook
          project={project}
          includeRates={includeRates}
          includeBudget={includeBudget}
        />
      </div>
    );
  });

  if (page === null) {
    redirect(`/sign-in?redirect=/book-preview/${id}`);
  }
  return page;
}
