import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import {
  simplifyVendorLane,
  vendorBestFor,
  vendorMarket,
  vendorOperationalSummary,
  vendorTrustSignals,
  vendorWatchItems,
} from "@/lib/resource-intelligence";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { shouldRenderQueueMetrics } from "@/lib/admin-empty-state";
import AddVendorsButton from "@/components/admin/AddVendorsButton";
import { getTenant } from "@/lib/tenant-context";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";

export const metadata = { title: "Vendors · Production Engine" };

export const dynamic = "force-dynamic";

const PAGE_SIZE = 48;

export default async function VendorsDirectory({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; q?: string; page?: string }>;
}) {
  const { category, q, page } = await searchParams;
  const search = (q ?? "").trim();
  const pageNum = Math.max(1, Number.parseInt(page ?? "1", 10) || 1);

  const where: Prisma.VendorWhereInput = {};
  if (category) where.vendorCategory = { slug: category };
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { category: { contains: search, mode: "insensitive" } },
      { contactName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      { city: { contains: search, mode: "insensitive" } },
      { state: { equals: search.toUpperCase() } },
      { serviceLanePrimary: { contains: search, mode: "insensitive" } },
      // aliases is String[], so `has` is an exact element match. Both casings
      // are tried because the column stores whatever the vendor was saved with.
      { aliases: { has: search } },
      { aliases: { has: search.toLowerCase() } },
    ];
  }

  const data = await runPageInTenantScope(async () => {
    if (search && jevSearchEnabled()) {
      const candidates = await prisma.vendor.findMany({
        where: { ...where, OR: undefined },
        select: { id: true, name: true, category: true, city: true, state: true, serviceLanePrimary: true },
        orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
      });
      const ids = await semanticSearchIds(search, candidates.map(row => ({ id: row.id, title: row.name, description: [row.category, row.city, row.state, row.serviceLanePrimary].filter(Boolean).join(" ") })));
      where.OR = [...(where.OR ?? []), { id: { in: ids } }];
    }
    return Promise.all([
    prisma.vendor.findMany({
      where,
      include: {
        vendorCategory: { select: { id: true, name: true, slug: true } },
        _count: { select: { quotes: true, commitments: true, invoices: true } },
      },
      orderBy: [
        { preferred: "desc" },
        { rankingScore: { sort: "desc", nulls: "last" } },
        { name: "asc" },
      ],
      take: PAGE_SIZE,
      skip: (pageNum - 1) * PAGE_SIZE,
    }),
    // Pagination truth: it has to match what the row list above can actually
    // return, fixture vendors included, or a real vendor past the last page
    // this reports could go unreachable.
    prisma.vendor.count({ where }),
    // sortOrder is the manual ordering a workspace sets; name breaks the tie,
    // because the column defaults to 0 and would otherwise leave the list in
    // whatever order the database returned.
    prisma.vendorCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    // Unfiltered, so an empty page can tell "you have no vendors" apart from
    // "your filter matched none of the vendors you have". Those are different
    // problems and they need different copy.
    prisma.vendor.count(),
    prisma.vendor.count({ where: { preferred: true, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } } }),
    // The header's own "Vendors" tile, unlike the pagination total above,
    // is a workspace census: it drops fixture vendors the same as every
    // other KPI a new workspace's example data could otherwise inflate.
    prisma.vendor.count({ where: { ...where, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } } }),
    // The spreadsheet import is workspace-admin only, so the add sheet offers
    // it only to someone the route will accept.
    holdsWorkspaceAdmin(getTenant()?.role),
  ]);
  });
  if (!data) redirect("/sign-in");
  const [rawVendors, total, categories, totalUnfiltered, preferredTotal, kpiTotal, canImport] = data;
  const vendors = rawVendors.map(({ vendorCategory, ...vendor }) => ({
    ...vendor,
    category: vendor.category ?? vendorCategory?.name ?? "Uncategorized",
    categoryRef: vendorCategory,
  }));

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentCategory = categories.find((c) => c.slug === category)?.name ?? null;

  function pageHref(p: number): string {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (search) params.set("q", search);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/app/vendors?${qs}` : "/app/vendors";
  }

  function categoryHref(slug?: string): string {
    const params = new URLSearchParams();
    if (slug) params.set("category", slug);
    if (search) params.set("q", search);
    const qs = params.toString();
    return qs ? `/app/vendors?${qs}` : "/app/vendors";
  }

  const profiles = vendors.map((vendor) => ({
    vendor,
    lane: simplifyVendorLane(vendor),
    market: vendorMarket(vendor),
    bestFor: vendorBestFor(vendor),
    trust: vendorTrustSignals(vendor, vendor._count),
    watch: vendorWatchItems(vendor, vendor._count),
    summary: vendorOperationalSummary(vendor, vendor._count),
  }));

  const featured = profiles.slice(0, 3);
  const stream = profiles.slice(3);

  return (
    <AdminPaperPage width="wide">
        <header className="grid gap-6 border-b border-card-border/35 pb-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-end">
          <div>
            <h1 className="font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.14em] text-white">
              Vendors
            </h1>
            {/* Always mounted. The only route to /app/vendors/new used to sit
                inside the populated branch, so a workspace with zero vendors
                could not create its first one. This is the page's one add
                control: the sheet it opens holds every way in. */}
            <div className="mt-4">
              <AddVendorsButton canImport={canImport} />
            </div>
          </div>
          {/* Rule 3. Behind an empty directory these read 0 / 0 / 1/1, which is
              not an answer the producer acts on. The empty state below already
              says there are no vendors and offers the action that fixes it. */}
          {shouldRenderQueueMetrics(total) ? (
            <dl className="grid grid-cols-3 gap-3 text-right">
              <Metric label="Vendors" value={kpiTotal.toLocaleString()} />
              <Metric label="Preferred" value={preferredTotal.toLocaleString()} tone="text-green-300" />
              <Metric label="Page" value={`${pageNum}/${totalPages}`} tone="text-amber-300" />
            </dl>
          ) : null}
        </header>

        <nav className="grid gap-2 sm:grid-cols-4">
          <PillarLink href="/app/locations" title="Locations" detail="Where to shoot" />
          <PillarLink href="/app/vendors" title="Vendors" detail="Track record" active />
          <PillarLink href="/app/vendors/quotes" title="Quotes" detail="Compare vendor prices" />
          <PillarLink href="/app/financials/procurement" title="Bills" detail="What you owe vendors" />
        </nav>

        <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
          <div className="space-y-7">
            <div className="space-y-4 border-b border-card-border/30 pb-5">
              <form className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]" action="/app/vendors">
                {category && <input type="hidden" name="category" value={category} />}
                <input aria-label="Search vendor, category, market, or other name..."
                  type="search"
                  name="q"
                  defaultValue={search}
                  placeholder="Search vendor, category, market, or other name..."
                  className="rounded-sm border border-card-border/70 bg-white/[0.025] px-3 py-2.5 text-sm text-steel outline-none placeholder:text-muted focus:border-steel/70"
                />
                <button
                  type="submit"
                  className="rounded-sm border border-card-border/70 px-4 py-2 text-xs uppercase tracking-widest text-chrome transition-colors hover:border-white/30 hover:text-steel font-[family-name:var(--font-heading)]"
                >
                  Search
                </button>
              </form>
              <div className="flex flex-wrap items-center gap-2">
                <Pill href={categoryHref()} active={!category}>
                  All vendors
                </Pill>
                {currentCategory && (
                  <Pill href={categoryHref(category)} active>
                    {currentCategory}
                  </Pill>
                )}
                {search && (
                  <Link
                    href={category ? `/app/vendors?category=${encodeURIComponent(category)}` : "/app/vendors"}
                    className="ml-auto text-[10px] uppercase tracking-widest text-muted underline-offset-4 hover:text-steel hover:underline font-[family-name:var(--font-heading)]"
                  >
                    Clear search
                  </Link>
                )}
              </div>
            </div>

            {profiles.length === 0 ? (
              <EmptyVendorState
                totalUnfiltered={totalUnfiltered}
                filtered={Boolean(category || search)}
                clearHref="/app/vendors"
                canImport={canImport}
              />
            ) : (
              <>
                <section className="space-y-4">
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Vendors to Call First
                      </p>
                      <h2 className="mt-2 font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
                        Best Fit
                      </h2>
                    </div>
                  </div>
                  <div className="grid gap-4 lg:grid-cols-3">
                    {featured.map((profile) => (
                      <VendorIntelligenceCard key={profile.vendor.id} profile={profile} featured />
                    ))}
                  </div>
                </section>

                <section className="space-y-3">
                  <div className="border-b border-card-border/30 pb-3">
                    <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                      More Vendors
                    </p>
                    <h2 className="mt-2 font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
                      Full Directory
                    </h2>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {stream.map((profile) => (
                      <VendorIntelligenceCard key={profile.vendor.id} profile={profile} />
                    ))}
                  </div>
                </section>
              </>
            )}

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-card-border/35 pt-4 text-xs text-muted">
                <span>
                  Page {pageNum} of {totalPages} / {total.toLocaleString()} vendors
                </span>
                <div className="flex gap-2">
                  {pageNum > 1 && (
                    <Link href={pageHref(pageNum - 1)} className="rounded-sm border border-card-border px-3 py-1 uppercase tracking-widest hover:text-steel">
                      Prev
                    </Link>
                  )}
                  {pageNum < totalPages && (
                    <Link href={pageHref(pageNum + 1)} className="rounded-sm border border-card-border px-3 py-1 uppercase tracking-widest hover:text-steel">
                      Next
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>

          <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
            <details className="paper-disclosure">
              <summary>
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                How to Pick a Vendor
              </p>
              </summary>
              <div className="space-y-4 pb-5">
                <Guidance title="Preferred" detail="Use when speed, producer confidence, or payout history matters more than lowest bid." tone="text-green-300" />
                <Guidance title="Compare" detail="Get at least two quotes when you do not know their rates, how fast they respond, or where they work." tone="text-amber-300" />
                <Guidance title="Notes" detail="After every job, note how fast they quoted, any overages, payment trouble, and whether you would book them again." tone="text-steel" />
              </div>
            </details>

            <details className="paper-disclosure">
              <summary className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel font-[family-name:var(--font-heading)]">
                Advanced Category Filters
              </summary>
              <div className="flex flex-wrap gap-2 pb-5">
                <Pill href={categoryHref()} active={!category}>
                  All
                </Pill>
                {categories.map((c) => (
                  <Pill key={c.id} href={categoryHref(c.slug)} active={category === c.slug}>
                    {c.name}
                  </Pill>
                ))}
              </div>
            </details>

            <section className="border-y border-card-border/35 py-5">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Next Steps
              </p>
              <div className="mt-4 grid gap-2">
                <QuietLink href="/app/vendors/quotes">Start quote comparison</QuietLink>
                <QuietLink href="/app/vendors/commitments">Review commitments</QuietLink>
                <QuietLink href="/app/vendors/purchase-orders">Authorize purchase orders</QuietLink>
                <QuietLink href="/app/vendors/invoices">Match vendor invoices</QuietLink>
              </div>
            </section>
          </aside>
        </section>
    </AdminPaperPage>
  );
}

function VendorIntelligenceCard({
  profile,
  featured = false,
}: {
  profile: {
    vendor: Awaited<ReturnType<typeof prisma.vendor.findMany>>[number] & {
      categoryRef: { id: string; name: string; slug: string } | null;
      _count: { quotes: number; commitments: number; invoices: number };
      preferred: boolean;
    };
    lane: string;
    market: string;
    bestFor: string[];
    trust: string[];
    watch: string[];
    summary: string;
  };
  featured?: boolean;
}) {
  const vendor = profile.vendor;
  return (
    <Link
      href={`/app/vendors/${vendor.id}`}
      className={`group rounded-sm border bg-white/[0.018] p-4 transition-colors hover:border-white/25 ${
        featured ? "border-steel/35" : "border-card-border/35"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            {profile.lane} / {profile.market}
          </p>
          <h3 className="mt-2 line-clamp-2 text-base font-medium text-steel group-hover:text-white">
            {vendor.name}
            <ExampleRecordTag recordId={vendor.id} />
          </h3>
        </div>
        {vendor.preferred && (
          <span className="shrink-0 rounded-sm bg-green-300 px-2 py-1 text-[10px] uppercase tracking-widest text-black font-[family-name:var(--font-heading)]">
            Preferred
          </span>
        )}
      </div>
      <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-chrome">{profile.summary}</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Signal title="Best For" items={profile.bestFor.slice(0, 2)} />
        <Signal title="Track record" items={profile.trust.slice(0, 2)} tone="text-green-300" />
        <Signal title="Watch" items={profile.watch.slice(0, 2)} tone="text-amber-300" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2 border-t border-card-border/25 pt-3">
        <Chip>{vendor._count.quotes} quotes</Chip>
        <Chip>{vendor._count.commitments} commitments</Chip>
        <Chip>{vendor._count.invoices} invoices</Chip>
      </div>
    </Link>
  );
}

function Signal({ title, items, tone = "text-steel" }: { title: string; items: string[]; tone?: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">{title}</p>
      <div className="mt-1 space-y-1">
        {items.map((item) => (
          <p key={item} className={`text-xs leading-relaxed ${tone}`}>
            {item}
          </p>
        ))}
      </div>
    </div>
  );
}

function Metric({ label, value, tone = "text-steel" }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-widest text-muted">{label}</dt>
      <dd className={`mt-1 font-[family-name:var(--font-heading)] text-xl tabular-nums ${tone}`}>{value}</dd>
    </div>
  );
}

function Pill({ href, active, children }: { href: string; active?: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded-sm border px-3 py-1.5 text-[10px] uppercase tracking-widest transition-colors font-[family-name:var(--font-heading)] ${
        active
          ? "border-steel bg-steel text-black"
          : "border-card-border/60 bg-white/[0.025] text-muted hover:border-white/30 hover:text-steel"
      }`}
    >
      {children}
    </Link>
  );
}

function PillarLink({ href, title, detail, active }: { href: string; title: string; detail: string; active?: boolean }) {
  return (
    <Link
      href={href}
      className={`rounded-sm border px-3 py-3 transition-colors ${
        active
          ? "border-steel/70 bg-steel text-black"
          : "border-card-border/40 bg-white/[0.015] text-steel hover:border-white/25"
      }`}
    >
      <span className="block text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">{title}</span>
      <span className={`mt-1 block text-xs ${active ? "text-black/70" : "text-muted"}`}>{detail}</span>
    </Link>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-sm border border-card-border/45 bg-black/35 px-2 py-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
      {children}
    </span>
  );
}

function Guidance({ title, detail, tone }: { title: string; detail: string; tone: string }) {
  return (
    <div className="grid grid-cols-[86px_minmax(0,1fr)] gap-3 border-l border-card-border/40 pl-3">
      <p className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${tone}`}>{title}</p>
      <p className="text-xs leading-relaxed text-muted">{detail}</p>
    </div>
  );
}

function QuietLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-sm border border-card-border/40 px-3 py-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-white/25 hover:text-steel font-[family-name:var(--font-heading)]"
    >
      {children}
    </Link>
  );
}

/**
 * Two states, not one. A workspace with no vendors at all and a workspace
 * whose filter matched nothing are different problems, and the old copy
 * ("no vendor candidates match this sourcing shape") addressed a power user
 * mid-comparison while the person reading it had just arrived with nothing.
 */
function EmptyVendorState({
  totalUnfiltered,
  filtered,
  clearHref,
  canImport,
}: {
  totalUnfiltered: number;
  filtered: boolean;
  clearHref: string;
  canImport: boolean;
}) {
  if (filtered && totalUnfiltered > 0) {
    return (
      <div className="border-y border-card-border/35 py-10">
        <p className="font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
          No vendor matches this search.
        </p>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          You have {totalUnfiltered.toLocaleString()} vendor{totalUnfiltered === 1 ? "" : "s"} on file. None of
          them match the current search or category. Clear the filters to see all of them, or use Add vendors
          above for the one you were looking for.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            href={clearHref}
            className="rounded-sm border border-card-border/70 px-4 py-2 text-xs uppercase tracking-widest text-muted transition-colors hover:border-white/30 hover:text-steel font-[family-name:var(--font-heading)]"
          >
            Clear filters
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="border-y border-card-border/35 py-10">
      <p className="font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
        No vendors yet.
      </p>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
        Vendors are the rental houses, gear suppliers, post facilities, and specialists you pay. Add one and you
        can log the prices it quotes you, book it to a project, authorize a purchase order against that booking,
        and match its invoices back to the PO.
      </p>
      {canImport ? (
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          Already keep your vendors in a spreadsheet? Add vendors, above, imports the whole list at once.
        </p>
      ) : null}
      <Link
        href="/app/vendors/new"
        className="mt-5 inline-block rounded-sm bg-steel px-4 py-2 text-xs uppercase tracking-widest text-black transition-colors hover:bg-white font-[family-name:var(--font-heading)]"
      >
        Add your first vendor
      </Link>
    </div>
  );
}
