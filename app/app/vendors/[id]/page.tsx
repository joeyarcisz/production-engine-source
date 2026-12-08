import { prisma } from "@/lib/prisma";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import PreferredRatesList from "@/components/admin/PreferredRatesList";
import VendorEditPanel from "@/components/admin/VendorEditPanel";
import W9RequestAction from "@/app/app/people/[id]/documents/W9RequestAction";
import { vendorRateCategory } from "@/lib/preferred-rate";
import VendorQuoteStatusChip from "@/components/admin/VendorQuoteStatusChip";
import VendorCommitmentStatusChip from "@/components/admin/VendorCommitmentStatusChip";
import VendorPaymentStatusChip from "@/components/admin/VendorPaymentStatusChip";
import {
  formatDollars,
  simplifyVendorLane,
  vendorBestFor,
  vendorMarket,
  vendorOperationalSummary,
  vendorTrustSignals,
  vendorWatchItems,
} from "@/lib/resource-intelligence";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ListPager, { clampPage, pageCount } from "@/components/admin/ListPager";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";
import { taxClassificationLabel } from "@/lib/tax-classification";

export const metadata = { title: "Vendor · Production Engine" };

export const dynamic = "force-dynamic";

const MEMORY_PAGE_SIZE = 10;

export default async function VendorDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    quotePage?: string;
    commitmentPage?: string;
    invoicePage?: string;
  }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const scoped = await runPageInTenantScope(async () => {
    const rawVendor = await prisma.vendor.findFirst({
      where: { id },
      include: {
        vendorCategory: true,
        _count: {
          select: { quotes: true, commitments: true, invoices: true },
        },
        // The latest W-9 ask, for the request control and the received file.
        w9Requests: {
          where: { status: { not: "CANCELLED" } },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            token: true,
            status: true,
            recipientEmail: true,
            lastEmailSentAt: true,
            lastEmailError: true,
            uploadedAt: true,
            expiresAt: true,
            fileName: true,
            taxClassification: true,
          },
        },
      },
    });
    // NOT `return null`. runPageInTenantScope answers null for "no session",
    // so a null here made a missing vendor indistinguishable from a signed-out
    // user: the guard below bounced a perfectly valid producer to /sign-in
    // (a real 307) and the notFound() line under it was unreachable. Absence
    // gets its own shape.
    if (!rawVendor) return { vendor: null } as const;
    const memory = rawVendor._count;
    const quotePages = pageCount(memory.quotes, MEMORY_PAGE_SIZE);
    const commitmentPages = pageCount(memory.commitments, MEMORY_PAGE_SIZE);
    const invoicePages = pageCount(memory.invoices, MEMORY_PAGE_SIZE);
    const quotePage = clampPage(sp.quotePage, quotePages);
    const commitmentPage = clampPage(sp.commitmentPage, commitmentPages);
    const invoicePage = clampPage(sp.invoicePage, invoicePages);
    const [rawQuotes, rawCommitments, rawInvoices, realQuoteCount, realCommitmentCount, realInvoiceCount] =
      await Promise.all([
        prisma.vendorQuote.findMany({
          where: { vendorId: id },
          include: {
            project: { select: { id: true, name: true } },
          },
          orderBy: { updatedAt: "desc" },
          skip: (quotePage - 1) * MEMORY_PAGE_SIZE,
          take: MEMORY_PAGE_SIZE,
        }),
        prisma.vendorCommitment.findMany({
          where: { vendorId: id },
          include: {
            project: { select: { id: true, name: true } },
          },
          orderBy: { updatedAt: "desc" },
          skip: (commitmentPage - 1) * MEMORY_PAGE_SIZE,
          take: MEMORY_PAGE_SIZE,
        }),
        prisma.vendorInvoice.findMany({
          where: { vendorId: id },
          include: {
            paymentStatuses: true,
            purchaseOrder: {
              select: {
                id: true,
                number: true,
                project: { select: { id: true, name: true } },
              },
            },
          },
          orderBy: { invoiceDate: "desc" },
          skip: (invoicePage - 1) * MEMORY_PAGE_SIZE,
          take: MEMORY_PAGE_SIZE,
        }),
        // The header's memory tiles below are this vendor's own lifetime
        // count, not a workspace total, but the guided example's fixture
        // booking is still not real work this vendor has done, so it is
        // dropped here the same way every other counted KPI drops it. memory.*
        // stays unfiltered: it feeds pagination for the (unfiltered) lists
        // above, which keep the fixture row and tag it.
        prisma.vendorQuote.count({
          where: { vendorId: id, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
        }),
        prisma.vendorCommitment.count({
          where: { vendorId: id, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
        }),
        prisma.vendorInvoice.count({
          where: { vendorId: id, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
        }),
      ]);
    const legacyWebsite =
      rawVendor.notes?.match(/^Website:\s*(https?:\/\/\S+)/m)?.[1] ?? null;
    return {
      vendor: {
        ...rawVendor,
        // Same coalesce the payment route files a rate under, so the panel
        // labels a row as this vendor's own category exactly when it is.
        category: vendorRateCategory(rawVendor),
        categoryRef: rawVendor.vendorCategory,
        preferred: rawVendor.preferred,
        website: rawVendor.website ?? legacyWebsite,
        address: rawVendor.address,
        city: rawVendor.city,
        state: rawVendor.state,
        sourceReference:
          rawVendor.sourceReference ??
          (rawVendor.origin === "BASELINE_SEED" ? "Shared baseline" : null),
        sourceUrl: rawVendor.sourceUrl,
        preferredBidEntryPath: rawVendor.preferredBidEntryPath,
        bookingChannelType: rawVendor.bookingChannelType,
        pricingVisibility: rawVendor.pricingVisibility,
        coverageType: rawVendor.coverageType,
      },
      recentQuotes: rawQuotes.map((quote) => ({
        ...quote,
        project: quote.project
          ? { id: quote.project.id, title: quote.project.name }
          : null,
        description: quote.notes ?? quote.quoteNumber ?? "Vendor quote",
        subtotal: quote.subtotalCents / 100,
        validUntil: quote.expiresAt,
      })),
      recentCommitments: rawCommitments.map((commitment) => ({
        ...commitment,
        project: { id: commitment.project.id, title: commitment.project.name },
        rate: commitment.rateCents == null ? null : commitment.rateCents / 100,
      })),
      recentInvoices: rawInvoices.map((invoice) => ({
        ...invoice,
        amount: invoice.amountCents / 100,
        paymentStatus: invoice.paymentStatuses[0] ?? {
          state: "pending" as const,
        },
        purchaseOrder: {
          ...invoice.purchaseOrder,
          project: {
            id: invoice.purchaseOrder.project.id,
            title: invoice.purchaseOrder.project.name,
          },
        },
      })),
      quotePage,
      quotePages,
      commitmentPage,
      commitmentPages,
      invoicePage,
      invoicePages,
      realQuoteCount,
      realCommitmentCount,
      realInvoiceCount,
    };
  });
  // null now means one thing only: there is no session.
  if (!scoped) redirect("/sign-in");
  // Absent, or belonging to another tenant (findFirst carries the tenant
  // filter, so both answer nothing). The caller cannot tell them apart, which
  // is the point.
  if (!scoped.vendor) notFound();
  const {
    vendor,
    recentQuotes,
    recentCommitments,
    recentInvoices,
    quotePage,
    quotePages,
    commitmentPage,
    commitmentPages,
    invoicePage,
    invoicePages,
    realQuoteCount,
    realCommitmentCount,
    realInvoiceCount,
  } = scoped;

  const memory = vendor._count;
  const latestW9 = vendor.w9Requests[0] ?? null;
  const basePath = `/app/vendors/${vendor.id}`;
  const otherPages = (
    keep: Array<["quotePage" | "commitmentPage" | "invoicePage", number]>,
  ): Record<string, string | undefined> =>
    Object.fromEntries(
      keep.map(([key, value]) => [key, value > 1 ? String(value) : undefined]),
    );
  const lane = simplifyVendorLane(vendor);
  const market = vendorMarket(vendor);
  const bestFor = vendorBestFor(vendor);
  const trust = vendorTrustSignals(vendor, memory);
  const watch = vendorWatchItems(vendor, memory);
  const summary = vendorOperationalSummary(vendor, memory);

  return (
    <AdminPaperPage width="wide">
      <div>
        <Link
          href="/app/vendors"
          className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)]"
        >
          Vendors
        </Link>
      </div>

      <header className="grid gap-6 border-b border-card-border/35 pb-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-end">
        <div>
          <div className="flex flex-wrap gap-2">
            <Chip>{lane}</Chip>
            <Chip>{market}</Chip>
            {vendor.preferred && <Chip tone="text-green-300">Preferred</Chip>}
          </div>
          <h1 className="mt-4 font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.14em] text-white">
            {vendor.name}
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-chrome">
            {summary}
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-right">
          <Metric label="Quotes" value={realQuoteCount.toString()} />
          <Metric
            label="Commitments"
            value={realCommitmentCount.toString()}
            tone="text-green-300"
          />
          <Metric
            label="Invoices"
            value={realInvoiceCount.toString()}
            tone="text-amber-300"
          />
        </dl>
      </header>

      <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-8">
          <section className="grid gap-4 md:grid-cols-3">
            <Signal title="Best For" items={bestFor} />
            <Signal title="Track record" items={trust} tone="text-green-300" />
            <Signal title="Watch" items={watch} tone="text-amber-300" />
          </section>

          <section className="grid gap-6 lg:grid-cols-2">
            <div className="border-y border-card-border/35 py-5">
              <div className="mb-4">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Preferred Rates
                </p>
                <h2 className="mt-2 font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
                  Past Prices
                </h2>
              </div>
              <PreferredRatesList
                vendorId={vendor.id}
                category={vendor.category}
                limit={5}
              />
            </div>

            <div className="border-y border-card-border/35 py-5">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                How to Book
              </p>
              <div className="mt-4 space-y-3">
                <Fact
                  label="Booking"
                  value={humanizeSourcingValue(
                    vendor.preferredBidEntryPath || vendor.bookingChannelType,
                    "Not confirmed",
                  )}
                />
                <Fact
                  label="Pricing"
                  value={humanizeSourcingValue(
                    vendor.pricingVisibility,
                    "Rates unknown",
                  )}
                />
                <Fact
                  label="Coverage"
                  value={humanizeSourcingValue(
                    vendor.coverageType,
                    "Not confirmed",
                  )}
                />
                <Fact
                  label="Contact"
                  value={
                    vendor.email || vendor.phone
                      ? "Direct contact on file"
                      : "No direct contact yet"
                  }
                />
              </div>
            </div>
          </section>

          <MemoryStream
            title="Past Quotes"
            emptyTitle="No quotes from this vendor."
            pager={
              <ListPager
                basePath={basePath}
                params={otherPages([
                  ["commitmentPage", commitmentPage],
                  ["invoicePage", invoicePage],
                ])}
                page={quotePage}
                totalPages={quotePages}
                total={memory.quotes}
                pageSize={MEMORY_PAGE_SIZE}
                pageParam="quotePage"
              />
            }
          >
            {recentQuotes.map((quote) => (
              <MemoryRow
                key={quote.id}
                title={
                  <>
                    {quote.description}
                    <ExampleRecordTag recordId={quote.id} />
                  </>
                }
                detail={
                  quote.project
                    ? quote.project.title
                    : "Not tied to a project"
                }
                href={
                  quote.project
                    ? `/app/production/projects/${quote.project.id}?tab=budget&panel=build`
                    : "/app/vendors/quotes"
                }
                meta={<VendorQuoteStatusChip status={quote.status} />}
                value={formatDollars(quote.subtotal)}
                foot={
                  quote.validUntil
                    ? `Valid until ${quote.validUntil.toISOString().slice(0, 10)}`
                    : "No expiry date"
                }
              />
            ))}
          </MemoryStream>

          <MemoryStream
            title="Past Bookings"
            emptyTitle="Never booked."
            pager={
              <ListPager
                basePath={basePath}
                params={otherPages([
                  ["quotePage", quotePage],
                  ["invoicePage", invoicePage],
                ])}
                page={commitmentPage}
                totalPages={commitmentPages}
                total={memory.commitments}
                pageSize={MEMORY_PAGE_SIZE}
                pageParam="commitmentPage"
              />
            }
          >
            {recentCommitments.map((commitment) => (
              <MemoryRow
                key={commitment.id}
                title={
                  <>
                    {commitment.description}
                    <ExampleRecordTag recordId={commitment.id} />
                  </>
                }
                detail={commitment.project.title}
                href={`/app/production/projects/${commitment.project.id}?tab=budget&panel=build`}
                meta={<VendorCommitmentStatusChip status={commitment.status} />}
                value={formatDollars(commitment.rate)}
                foot={
                  [
                    commitment.startDate?.toISOString().slice(0, 10),
                    commitment.endDate?.toISOString().slice(0, 10),
                  ]
                    .filter(Boolean)
                    .join(" - ") || "Dates not set"
                }
              />
            ))}
          </MemoryStream>

          <MemoryStream
            title="Past Invoices"
            emptyTitle="Never invoiced Production Engine."
            pager={
              <ListPager
                basePath={basePath}
                params={otherPages([
                  ["quotePage", quotePage],
                  ["commitmentPage", commitmentPage],
                ])}
                page={invoicePage}
                totalPages={invoicePages}
                total={memory.invoices}
                pageSize={MEMORY_PAGE_SIZE}
                pageParam="invoicePage"
              />
            }
          >
            {recentInvoices.map((invoice) => (
              <MemoryRow
                key={invoice.id}
                title={
                  <>
                    {invoice.invoiceNumber}
                    <ExampleRecordTag recordId={invoice.id} />
                  </>
                }
                detail={`${invoice.purchaseOrder.project?.title ?? "No project"} / ${invoice.purchaseOrder.number}`}
                href={
                  invoice.purchaseOrder.project
                    ? `/app/production/projects/${invoice.purchaseOrder.project.id}?tab=budget&panel=deliver`
                    : "/app/vendors/invoices"
                }
                meta={
                  <VendorPaymentStatusChip
                    state={invoice.paymentStatus?.state ?? "pending"}
                  />
                }
                value={formatDollars(invoice.amount)}
                foot={`Invoice date ${invoice.invoiceDate.toISOString().slice(0, 10)}`}
              />
            ))}
          </MemoryStream>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
          <section className="border-y border-card-border/35 py-5">
            <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              How Booking Works
            </p>
            <div className="mt-4 space-y-3">
              <LifecycleStep
                title="Quote"
                detail="Compare price, speed, and reliability before recommending."
                active={recentQuotes.length > 0}
              />
              <LifecycleStep
                title="Commitment"
                detail="Book only once scope, rate, and dates are set."
                active={recentCommitments.length > 0}
              />
              <LifecycleStep
                title="PO"
                detail="Approve the spend before the invoice arrives."
                active={recentInvoices.length > 0}
              />
              <LifecycleStep
                title="Notes"
                detail="Note how the job went, any payment trouble, and whether you would book them again."
                active={memory.invoices > 0}
              />
            </div>
          </section>

          {/* The one section on this page that writes. Everything above is
              read back from quotes, commitments and invoices; the vendor's
              own fields were typed once on /app/vendors/new and had no
              second chance until this panel existed. */}
          <section className="border-t border-card-border/35 pt-5">
            <h2 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              W-9
            </h2>
            <p className="mt-1 text-xs text-muted">
              {vendor.w9OnFile ? "On file." : "Not on file. 1099 prep flags a vendor paid over the line without one."}
              {latestW9?.status === "RECEIVED" && latestW9.taxClassification
                ? ` On upload they declared: ${taxClassificationLabel(latestW9.taxClassification)}.`
                : ""}
              {latestW9?.status === "RECEIVED" ? (
                <>
                  {" "}
                  <a
                    href={`/api/vendors/${vendor.id}/w9-request/${latestW9.id}/file`}
                    className="inline-flex min-h-11 items-center text-steel underline"
                  >
                    View the uploaded W-9
                  </a>
                </>
              ) : null}
            </p>
            <div className="mt-3">
              <W9RequestAction
                endpoint={`/api/vendors/${vendor.id}/w9-request`}
                recipientEmail={vendor.email}
                currentRequest={
                  latestW9
                    ? {
                        ...latestW9,
                        lastEmailSentAt: latestW9.lastEmailSentAt?.toISOString() ?? null,
                        uploadedAt: latestW9.uploadedAt?.toISOString() ?? null,
                        expiresAt: latestW9.expiresAt?.toISOString() ?? null,
                      }
                    : null
                }
              />
            </div>
          </section>

          <section className="border-t border-card-border/35 pt-5">
            <VendorEditPanel
              vendor={{
                id: vendor.id,
                name: vendor.name,
                category: vendor.category,
                categoryId: vendor.categoryId,
                contactName: vendor.contactName,
                email: vendor.email,
                phone: vendor.phone,
                website: vendor.website,
                address: vendor.address,
                city: vendor.city,
                hours: vendor.hours,
                preferred: vendor.preferred,
                notes: vendor.notes,
                w9OnFile: vendor.w9OnFile,
                taxClassification: vendor.taxClassification,
              }}
            />
          </section>

          <details className="border-y border-card-border/35 py-5">
            <summary className="cursor-pointer list-none text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel font-[family-name:var(--font-heading)]">
              Contact & Source
            </summary>
            <div className="mt-4 space-y-3">
              {vendor.email && <Fact label="Email" value={vendor.email} />}
              {vendor.phone && <Fact label="Phone" value={vendor.phone} />}
              {vendor.website && (
                <Fact
                  label="Website"
                  value={
                    <a
                      href={
                        vendor.website.startsWith("http")
                          ? vendor.website
                          : `https://${vendor.website}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-steel underline-offset-4 hover:text-white hover:underline"
                    >
                      Open site
                    </a>
                  }
                />
              )}
              {vendor.address && (
                <Fact
                  label="Address"
                  value={[vendor.address, vendor.city, vendor.state]
                    .filter(Boolean)
                    .join(", ")}
                />
              )}
              {vendor.sourceReference && (
                <Fact label="Source" value={vendor.sourceReference} />
              )}
              {vendor.sourceUrl && (
                <Fact
                  label="Reference"
                  value={
                    <a
                      href={vendor.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-steel underline-offset-4 hover:text-white hover:underline"
                    >
                      Open reference
                    </a>
                  }
                />
              )}
            </div>
          </details>

          <section className="border-y border-card-border/35 py-5">
            <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Workflow
            </p>
            <div className="mt-4 grid gap-2">
              <QuietLink href="/app/vendors/quotes">Compare quotes</QuietLink>
              <QuietLink href="/app/vendors/commitments">
                Review commitments
              </QuietLink>
              <QuietLink href="/app/vendors/purchase-orders">
                Authorize PO
              </QuietLink>
              <QuietLink href="/app/vendors/invoices">Match invoice</QuietLink>
            </div>
          </section>
        </aside>
      </section>
    </AdminPaperPage>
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
    <section className="border-y border-card-border/35 py-5">
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {title}
      </p>
      <div className="mt-3 space-y-2">
        {items.map((item) => (
          <p key={item} className={`text-sm leading-relaxed ${tone}`}>
            {item}
          </p>
        ))}
      </div>
    </section>
  );
}

function humanizeSourcingValue(
  value: string | null | undefined,
  fallback: string,
): string {
  const raw = value?.trim();
  if (!raw) return fallback;

  const lower = raw.toLowerCase();
  const signals: string[] = [];
  if (
    lower.includes("email:") ||
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(raw)
  ) {
    signals.push("Email path");
  }
  if (lower.includes("phone:") || /\d{3}[-.\s)]*\d{3}[-.\s]*\d{4}/.test(raw)) {
    signals.push("Phone path");
  }
  if (lower.includes("http://") || lower.includes("https://")) {
    signals.push(
      lower.includes("pricing") || lower.includes("fee")
        ? "Pricing reference"
        : "Public reference",
    );
  }
  if (lower.includes("booking")) signals.push("Booking path");
  if (lower.includes("permit")) signals.push("Permit office path");

  if (signals.length > 0) return [...new Set(signals)].join(" / ");

  return raw
    .replace(/[_|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function MemoryStream({
  title,
  emptyTitle,
  children,
  pager,
}: {
  title: string;
  emptyTitle: string;
  children: React.ReactNode;
  pager?: React.ReactNode;
}) {
  const rows = Array.isArray(children)
    ? children.filter(Boolean)
    : children
      ? [children]
      : [];
  if (rows.length === 0) {
    return (
      <section className="flex flex-wrap items-baseline gap-3 border-y border-card-border/35 py-3">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {title}
        </p>
        <p className="text-xs text-muted">{emptyTitle}</p>
      </section>
    );
  }

  return (
    <section>
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {title}
      </p>
      <div className="mt-3 divide-y divide-card-border/25 border-y border-card-border/35">
        {rows}
      </div>
      {pager}
    </section>
  );
}

function MemoryRow({
  title,
  detail,
  href,
  meta,
  value,
  foot,
}: {
  // A vendor's own quotes/commitments/invoices are a row list, so the guided
  // example's fixture booking stays here and is tagged rather than dropped
  // (lib/example-project.ts); the tag rides alongside the title as a node.
  title: React.ReactNode;
  detail: string;
  href: string;
  meta: React.ReactNode;
  value: string | null;
  foot: string;
}) {
  return (
    <Link
      href={href}
      className="group grid gap-3 py-4 transition-colors hover:bg-white/[0.02] sm:grid-cols-[minmax(0,1fr)_130px_110px] sm:items-center"
    >
      <div className="min-w-0">
        <p className="truncate text-sm text-steel group-hover:text-white">
          {title}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-muted">{detail}</p>
        <p className="mt-1 text-[10px] uppercase tracking-widest text-muted/70 font-[family-name:var(--font-heading)]">
          {foot}
        </p>
      </div>
      <div>{meta}</div>
      {value && (
        <p className="text-sm text-steel tabular-nums sm:text-right">{value}</p>
      )}
    </Link>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
      <dt className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </dt>
      <dd className="min-w-0 text-right text-sm text-chrome">{value}</dd>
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

function Chip({
  children,
  tone = "text-chrome",
}: {
  children: React.ReactNode;
  tone?: string;
}) {
  return (
    <span
      className={`rounded-sm border border-card-border/45 bg-black/35 px-2 py-1 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${tone}`}
    >
      {children}
    </span>
  );
}

function LifecycleStep({
  title,
  detail,
  active,
}: {
  title: string;
  detail: string;
  active: boolean;
}) {
  return (
    <div className="grid grid-cols-[86px_minmax(0,1fr)] gap-3 border-l border-card-border/40 pl-3">
      <p
        className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${active ? "text-green-300" : "text-muted"}`}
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
