import { prisma } from "@/lib/prisma";
import Link from "next/link";
import VendorQuoteStatusChip from "@/components/admin/VendorQuoteStatusChip";
import {
  formatDollars,
  simplifyVendorLane,
  vendorBestFor,
  vendorTrustSignals,
} from "@/lib/resource-intelligence";
import type {
  Vendor,
  VendorCategory,
  VendorQuoteStatus,
} from "@prisma/client";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { getTenant } from "@/lib/tenant-context";
import { decidePathAccess } from "@/lib/section-permissions";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import AddQuoteButton from "@/components/vendors/AddQuoteButton";
import LogVendorQuoteForm from "@/components/vendors/LogVendorQuoteForm";
import { UpstreamNotice } from "@/components/vendors/CreatePanel";
import { sourcingQuoteWhere } from "@/lib/sourcing-scope";
import type { Prisma } from "@prisma/client";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";

export const metadata = { title: "Vendor quotes · Production Engine" };

export const dynamic = "force-dynamic";

type VendorForIntel = Vendor & {
  categoryRef: Pick<VendorCategory, "id" | "name" | "slug"> | null;
  _count: { quotes: number; commitments: number; invoices: number };
};

type QuoteWithIntel = {
  id: string;
  vendor: VendorForIntel;
  project: { id: string; title: string } | null;
  status: VendorQuoteStatus;
  description: string;
  subtotal: number;
  validUntil: Date | null;
};

/**
 * How many quotes the three lists below the header render. The header metrics
 * read every quote regardless; this is a list size, not an answer.
 */
const QUOTE_LIST_WINDOW = 100;

export default async function QuotesQueue({
  searchParams,
}: {
  searchParams: Promise<{
    project?: string | string[];
    vendor?: string | string[];
  }>;
}) {
  const { project: projectParam, vendor: vendorParam } = await searchParams;
  const requestedProjectId =
    typeof projectParam === "string" && projectParam ? projectParam : null;
  const requestedVendorId =
    typeof vendorParam === "string" && vendorParam ? vendorParam : null;

  const data = await runPageInTenantScope(async () => {
    // A project's Budget tab links here with ?project=<id>. An id that is not
    // a live project of this workspace is ignored, so a stale link shows the
    // whole queue instead of an empty page that looks like lost data.
    const scopedProject = requestedProjectId
      ? await prisma.project.findFirst({
          where: { id: requestedProjectId, deletedAt: null },
          select: { id: true, name: true },
        })
      : null;
    // A vendor's own page can link here with ?vendor=<id> to open the form
    // pre-filled. A stale id is ignored the same way a stale project is.
    const scopedVendor = requestedVendorId
      ? await prisma.vendor.findFirst({
          where: { id: requestedVendorId },
          select: { id: true },
        })
      : null;
    const LIVE_QUOTES = sourcingQuoteWhere(scopedProject?.id ?? null);
    // The header counts skip example quotes and any quote on an example
    // project, same as every money aggregate. They still go through
    // LIVE_QUOTES (the sourcing rule is written once); the list keeps example
    // rows and tags them instead of dropping them.
    const NOT_EXAMPLE_QUOTE: Prisma.VendorQuoteWhereInput = {
      id: { not: { startsWith: EXAMPLE_ID_PREFIX } },
      NOT: { project: { is: { OR: [{ isExample: true }, { id: { startsWith: EXAMPLE_ID_PREFIX } }] } } },
    };
    const rows = await Promise.all([
      prisma.vendorQuote.findMany({
        where: LIVE_QUOTES,
        include: {
          vendor: {
            include: {
              vendorCategory: { select: { id: true, name: true, slug: true } },
              _count: {
                select: { quotes: true, commitments: true, invoices: true },
              },
            },
          },
          project: { select: { id: true, name: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: QUOTE_LIST_WINDOW,
      }),
      // Options for the create form. A quote needs a vendor; the project is
      // optional, because producers price options before a job is booked.
      prisma.vendor.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 500,
      }),
      prisma.project.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
        orderBy: { updatedAt: "desc" },
        take: 200,
      }),
      // The three numbers in the header, each read over every quote the workspace
      // has rather than over the hundred most recently touched. They used to be
      // counted from the same array that fills the lists, so a workspace past a
      // hundred quotes was told it had fewer sourcing decisions open than it did,
      // and "Active" is the tile a producer scans to decide there is nothing left
      // to chase.
      prisma.vendorQuote.count({
        where: { ...LIVE_QUOTES, AND: [NOT_EXAMPLE_QUOTE], status: { in: ["draft", "open"] } },
      }),
      prisma.vendorQuote.count({
        where: { ...LIVE_QUOTES, AND: [NOT_EXAMPLE_QUOTE], status: { in: ["accepted", "converted"] } },
      }),
      prisma.vendorQuote.aggregate({
        _sum: { subtotalCents: true },
        where: { ...LIVE_QUOTES, AND: [NOT_EXAMPLE_QUOTE] },
      }),
      // Raw total for the windowing note, matched to what the (unfiltered)
      // list above can return. quotedTotals above excludes fixture quotes for
      // the KPI, so it can't double as the true row count anymore.
      prisma.vendorQuote.count({ where: LIVE_QUOTES }),
    ]);
    // Which doors the add sheet may offer. Logging a quote is admin-only (POST
    // /api/vendor-quotes runs requireAdminUser({ adminOnly: true })); the
    // project path opens a job first (the `production` section). Each is
    // decided by the same predicate that guards what it points at, read from
    // the tenant scope this page already runs in.
    const authority = getTenant() ?? {};
    const canCreate = decidePathAccess(
      "/api/vendor-quotes",
      authority,
      "POST",
    ).allow;
    const canOpenProjects = decidePathAccess(
      "/app/production/projects",
      authority,
    ).allow;
    return { rows, scopedProject, scopedVendor, canCreate, canOpenProjects };
  });
  if (!data) redirect("/sign-in");
  const { scopedProject, scopedVendor, canCreate, canOpenProjects } = data;
  const [
    rawQuotes,
    vendorOptions,
    projectOptions,
    activeCount,
    acceptedCount,
    quotedTotals,
    totalQuoteCount,
  ] = data.rows;
  const quotes: QuoteWithIntel[] = rawQuotes.map(
    ({ vendor, project, ...quote }) => ({
      id: quote.id,
      status: quote.status,
      description: quote.notes ?? quote.quoteNumber ?? "Vendor quote",
      subtotal: quote.subtotalCents / 100,
      validUntil: quote.expiresAt,
      project: project ? { id: project.id, title: project.name } : null,
      vendor: {
        ...vendor,
        category:
          vendor.category ?? vendor.vendorCategory?.name ?? "Uncategorized",
        categoryRef: vendor.vendorCategory,
      },
    }),
  );

  // The three lists describe the window, which is what a list is for. The
  // header describes the workspace, and the note under it says so when the two
  // can differ.
  const activeQuotes = quotes.filter(
    (quote) => quote.status === "draft" || quote.status === "open",
  );
  const acceptedQuotes = quotes.filter(
    (quote) => quote.status === "accepted" || quote.status === "converted",
  );
  const closedQuotes = quotes.filter(
    (quote) => quote.status === "expired" || quote.status === "rejected",
  );
  const quotedAmount = (quotedTotals._sum.subtotalCents ?? 0) / 100;
  const windowed = totalQuoteCount > quotes.length;

  return (
    <AdminPaperPage width="wide">
      <header className="grid gap-6 border-b border-card-border/35 pb-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-end">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.14em] text-white">
            Vendor Quotes
          </h1>
          <AddQuoteButton
            canCreate={canCreate}
            canOpenProjects={canOpenProjects}
            vendors={vendorOptions}
            projects={projectOptions}
            defaultProjectId={scopedProject?.id}
            defaultVendorId={scopedVendor?.id}
            autoOpen={quotes.length > 0 && Boolean(scopedVendor)}
          />
        </div>
        <dl className="grid grid-cols-3 gap-3 text-right">
          <Metric
            label="Active"
            value={activeCount.toString()}
            tone="text-amber-300"
          />
          <Metric
            label="Accepted"
            value={acceptedCount.toString()}
            tone="text-green-300"
          />
          <Metric label="Quoted" value={formatDollars(quotedAmount) ?? "$0"} />
        </dl>
      </header>

      {scopedProject ? (
        <p className="text-sm text-steel">
          Showing quotes for {scopedProject.name}.{" "}
          <Link
            href="/app/vendors/quotes"
            className="paper-quiet text-muted underline underline-offset-2 hover:text-steel"
          >
            Show every project
          </Link>
        </p>
      ) : null}

      {windowed ? (
        <p className="text-xs text-muted">
          These three read every quote. The lists below show the {quotes.length}{" "}
          most recently updated, so a quote older than that is counted above
          without appearing in them.
        </p>
      ) : null}

      <nav className="grid gap-2 sm:grid-cols-4">
        <PillarLink
          href="/app/locations"
          title="Locations"
          detail="Where to shoot"
        />
        <PillarLink
          href="/app/vendors"
          title="Vendors"
          detail="Track record"
        />
        <PillarLink
          href="/app/vendors/quotes"
          title="Quotes"
          detail="Compare vendor prices"
          active
        />
        <PillarLink
          href="/app/financials/procurement"
          title="Bills"
          detail="What you owe vendors"
        />
      </nav>

      {quotes.length === 0 ? (
        <EmptySourcingState
          vendors={vendorOptions}
          projects={projectOptions}
          defaultProjectId={scopedProject?.id}
          defaultVendorId={scopedVendor?.id}
        />
      ) : (
        <section className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_330px]">
          <div className="space-y-8">
            <QuoteGroup
              title="Still Deciding"
              detail="Open and draft quotes to compare before you book anyone."
              quotes={activeQuotes}
              emptyTitle="No open quotes."
              emptyDetail="Log a quote from each vendor you are considering, then compare them here."
            />
            <QuoteGroup
              title="Recommended / Booked"
              detail="Quotes you accepted or booked, kept for reference on the next job."
              quotes={acceptedQuotes}
              emptyTitle="No accepted quotes yet."
              emptyDetail="Accepted quote decisions will appear here for procurement sequencing."
            />
            <QuoteGroup
              title="Closed Quotes"
              detail="Expired or rejected prices retained for future comparison context."
              quotes={closedQuotes}
              emptyTitle="No closed quotes yet."
              emptyDetail="Expired and rejected bids will appear here after sourcing decisions are made."
            />
          </div>

          <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
            <section className="border-y border-card-border/35 py-5">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Picking a Vendor
              </p>
              <div className="mt-4 space-y-4">
                <Guidance
                  title="Compare"
                  detail="Weigh price, reliability, and turnaround together, not price alone."
                  tone="text-amber-300"
                />
                <Guidance
                  title="Commit"
                  detail="Book only once scope, dates, and who approves the spend are clear."
                  tone="text-green-300"
                />
                <Guidance
                  title="History"
                  detail="Keep turned-down and expired quotes as past prices for the next job."
                  tone="text-steel"
                />
              </div>
            </section>
            <section className="border-y border-card-border/35 py-5">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Next Steps
              </p>
              <div className="mt-4 grid gap-2">
                <QuietLink href="/app/vendors">Find a vendor</QuietLink>
                <QuietLink href="/app/vendors/commitments">
                  Review commitments
                </QuietLink>
                <QuietLink href="/app/vendors/purchase-orders">
                  Purchase orders
                </QuietLink>
                <QuietLink href="/app/financials/procurement">
                  Bills
                </QuietLink>
              </div>
            </section>
          </aside>
        </section>
      )}
    </AdminPaperPage>
  );
}

function QuoteGroup({
  title,
  detail,
  quotes,
  emptyTitle,
  emptyDetail,
}: {
  title: string;
  detail: string;
  quotes: QuoteWithIntel[];
  emptyTitle: string;
  emptyDetail: string;
}) {
  return (
    <section>
      <div className="border-b border-card-border/30 pb-3">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {title}
        </p>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
          {detail}
        </p>
      </div>
      <div className="mt-3 grid gap-3">
        {quotes.length === 0 ? (
          <div className="border-y border-card-border/35 py-5">
            <p className="text-sm text-steel">{emptyTitle}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {emptyDetail}
            </p>
          </div>
        ) : (
          quotes.map((quote) => <QuoteCard key={quote.id} quote={quote} />)
        )}
      </div>
    </section>
  );
}

function QuoteCard({ quote }: { quote: QuoteWithIntel }) {
  const lane = simplifyVendorLane(quote.vendor);
  const bestFor = vendorBestFor(quote.vendor).slice(0, 2);
  const trust = vendorTrustSignals(quote.vendor, quote.vendor._count).slice(
    0,
    2,
  );
  const recommendation =
    quote.status === "accepted" || quote.status === "converted"
      ? "Picked. Get the PO approved before the work starts."
      : quote.status === "open"
        ? "Get at least one other quote before you book."
        : quote.status === "draft"
          ? "Pin down the scope and turnaround before you send it."
          : "Kept as a past price. Get a fresh quote before you use it.";

  // The card is one anchor, so it gets one destination, and the quote record is
  // the only one that answers "what did they actually bid". It carries the
  // line-item breakdown and the accept / book / reject controls, and it links on
  // to the project and the vendor from its own facts. Before it existed this
  // card had to send the producer to the project budget instead, which is why a
  // logged bid could never be read back.
  return (
    <Link
      href={`/app/vendors/quotes/${quote.id}`}
      className="group grid gap-4 rounded-sm border border-card-border/35 bg-white/[0.015] p-4 transition-colors hover:border-white/25 lg:grid-cols-[minmax(0,1fr)_210px_120px]"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap gap-2">
          <Chip>{lane}</Chip>
          <Chip>{quote.project?.title ?? "Unassigned"}</Chip>
        </div>
        <h3 className="mt-3 text-base font-medium text-steel group-hover:text-white">
          {quote.vendor.name}
          <ExampleRecordTag recordId={quote.id} />
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-chrome">
          {quote.description}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          {recommendation}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <Signal title="Best For" items={bestFor} />
        <Signal title="Track record" items={trust} tone="text-green-300" />
      </div>
      <div className="flex flex-col gap-3 lg:items-end">
        <VendorQuoteStatusChip status={quote.status} />
        <p className="font-[family-name:var(--font-heading)] text-xl text-steel tabular-nums">
          {formatDollars(quote.subtotal)}
        </p>
        <p className="text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {quote.validUntil
            ? `Valid until ${quote.validUntil.toISOString().slice(0, 10)}`
            : "No expiry date"}
        </p>
      </div>
    </Link>
  );
}

function Signal({
  title,
  items,
  tone = "text-steel",
}: {
  title: string;
  items: string[];
  tone?: string;
}) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {title}
      </p>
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

function Metric({
  label,
  value,
  tone = "text-steel",
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-widest text-muted">
        {label}
      </dt>
      <dd
        className={`mt-1 font-[family-name:var(--font-heading)] text-xl tabular-nums ${tone}`}
      >
        {value}
      </dd>
    </div>
  );
}

function PillarLink({
  href,
  title,
  detail,
  active,
}: {
  href: string;
  title: string;
  detail: string;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`rounded-sm border px-3 py-3 transition-colors ${
        active
          ? "border-steel/70 bg-steel text-black"
          : "border-card-border/40 bg-white/[0.015] text-steel hover:border-white/25"
      }`}
    >
      <span className="block text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
        {title}
      </span>
      <span
        className={`mt-1 block text-xs ${active ? "text-black/70" : "text-muted"}`}
      >
        {detail}
      </span>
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

function Guidance({
  title,
  detail,
  tone,
}: {
  title: string;
  detail: string;
  tone: string;
}) {
  return (
    <div className="grid grid-cols-[86px_minmax(0,1fr)] gap-3 border-l border-card-border/40 pl-3">
      <p
        className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${tone}`}
      >
        {title}
      </p>
      <p className="text-xs leading-relaxed text-muted">{detail}</p>
    </div>
  );
}

function QuietLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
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
 * A quote is something a producer starts by hand: a vendor sends a price and
 * you write it down. So the create form is the empty state, opened.
 *
 * It has exactly one prerequisite, a vendor. When there is none, this points
 * at /app/vendors/new, which is a real form, not at another empty page.
 */
function EmptySourcingState({
  vendors,
  projects,
  defaultProjectId,
  defaultVendorId,
}: {
  vendors: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  defaultProjectId?: string;
  defaultVendorId?: string;
}) {
  return (
    <div className="space-y-5 border-y border-card-border/35 py-10">
      <div>
        <p className="font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
          No vendor quotes yet.
        </p>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          A quote is a price a vendor gave you, written down before you book
          anyone. Keeping them here lets you put two bids on the same scope side
          by side, and the losing price stays on file as reference for the next
          job.
        </p>
      </div>
      {vendors.length === 0 ? (
        <UpstreamNotice
          title="You need a vendor before you can log a quote."
          detail="A quote belongs to the company that sent it. Add that company first, then come back and record what they charge."
          actionLabel="Add a vendor"
          href="/app/vendors/new"
        />
      ) : (
        <LogVendorQuoteForm
          vendors={vendors}
          projects={projects}
          defaultProjectId={defaultProjectId}
          defaultVendorId={defaultVendorId}
          defaultOpen
        />
      )}
    </div>
  );
}
