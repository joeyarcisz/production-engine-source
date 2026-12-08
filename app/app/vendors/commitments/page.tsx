import { prisma } from "@/lib/prisma";
import Link from "next/link";
import VendorCommitmentStatusChip from "@/components/admin/VendorCommitmentStatusChip";
import {
  formatDollars,
  simplifyVendorLane,
  vendorBestFor,
  vendorTrustSignals,
} from "@/lib/resource-intelligence";
import type { Vendor, VendorCategory, VendorCommitmentStatus } from "@prisma/client";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import IssuePurchaseOrderButton from "@/components/admin/IssuePurchaseOrderButton";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EXCLUDE_EXAMPLE_PROJECT_WHERE } from "@/lib/example-project";
import BookVendorForm from "@/components/vendors/BookVendorForm";
import { UpstreamNotice } from "@/components/vendors/CreatePanel";

export const metadata = { title: "Commitments · Production Engine" };

export const dynamic = "force-dynamic";

type VendorForIntel = Vendor & {
  categoryRef: Pick<VendorCategory, "id" | "name" | "slug"> | null;
  _count: { quotes: number; commitments: number; invoices: number };
};

type CommitmentWithIntel = {
  id: string;
  vendor: VendorForIntel;
  project: { id: string; title: string };
  status: VendorCommitmentStatus;
  description: string;
  startDate: Date | null;
  endDate: Date | null;
  rate: number | null;
  purchaseOrders: Array<{ id: string; amount: number; status: string }>;
};

/**
 * How many commitments the lists render. The header metrics read every
 * commitment regardless; this is a list size, not an answer.
 */
const COMMITMENT_TABLE_WINDOW = 100;

export default async function CommitmentsQueue() {
  const data = await runPageInTenantScope(() => Promise.all([
    prisma.vendorCommitment.findMany({
      where: {
        project: { deletedAt: null },
      },
      include: {
        vendor: {
          include: {
            vendorCategory: { select: { id: true, name: true, slug: true } },
            _count: { select: { quotes: true, commitments: true, invoices: true } },
          },
        },
        project: { select: { id: true, name: true } },
        purchaseOrders: { select: { id: true, amountCents: true, status: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: COMMITMENT_TABLE_WINDOW,
    }),
    // The three header numbers, each read over every commitment rather than
    // over the window above. They used to be derived from the same hundred
    // rows that fill the lists, so a workspace past that many understated what
    // it had committed and, worse, reported "Needs PO: 0" while an unauthorized
    // booking sat outside the window. A warning light wired to the newest
    // hundred rows is not a warning light.
    prisma.vendorCommitment.count({
      where: {
        project: { deletedAt: null, ...EXCLUDE_EXAMPLE_PROJECT_WHERE },
        status: { in: ["booked", "active"] },
      },
    }),
    prisma.vendorCommitment.count({
      where: {
        project: { deletedAt: null, ...EXCLUDE_EXAMPLE_PROJECT_WHERE },
        status: { not: "cancelled" },
        // No PO at all, which is what the list below means by needs one.
        purchaseOrders: { none: {} },
      },
    }),
    prisma.vendorCommitment.aggregate({
      _sum: { rateCents: true },
      where: { project: { deletedAt: null, ...EXCLUDE_EXAMPLE_PROJECT_WHERE } },
    }),
    // Row-count for the windowing note below, not a KPI: it has to match what
    // the (unfiltered) list query can return, examples included, or "windowed"
    // could read false while rows past the window still exist.
    prisma.vendorCommitment.count({ where: { project: { deletedAt: null } } }),
    // Options for the create form. A booking needs both a vendor and a live
    // project; either one missing is its own message, not a dead form.
    prisma.vendor.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" }, take: 500 }),
    prisma.project.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { updatedAt: "desc" },
      take: 200,
    }),
  ]));
  if (!data) redirect("/sign-in");
  const [
    rawCommitments,
    liveCount,
    needsPoCount,
    committedTotal,
    commitmentCount,
    vendorOptions,
    projectOptions,
  ] = data;
  const commitments: CommitmentWithIntel[] = rawCommitments.map(({ vendor, project, purchaseOrders, ...commitment }) => ({
    id: commitment.id,
    status: commitment.status,
    description: commitment.description,
    startDate: commitment.startDate,
    endDate: commitment.endDate,
    rate: commitment.rateCents == null ? null : commitment.rateCents / 100,
    project: { id: project.id, title: project.name },
    purchaseOrders: purchaseOrders.map((po) => ({ id: po.id, amount: po.amountCents / 100, status: po.status })),
    vendor: {
      ...vendor,
      category: vendor.category ?? vendor.vendorCategory?.name ?? "Uncategorized",
      categoryRef: vendor.vendorCategory,
    },
  }));

  // The header numbers describe the workspace. The lists below describe the
  // window, which is what a list is for; the note under the header says so when
  // the two can differ.
  const committedValue = (committedTotal._sum.rateCents ?? 0) / 100;
  const windowed = commitmentCount > commitments.length;

  const liveCommitments = commitments.filter((c) => c.status === "booked" || c.status === "active");
  const fulfilledCommitments = commitments.filter((c) => c.status === "fulfilled");
  const cancelledCommitments = commitments.filter((c) => c.status === "cancelled");

  return (
    <AdminPaperPage width="wide">
        <header className="grid gap-6 border-b border-card-border/35 pb-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-end">
          <div>
            <h1 className="font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.14em] text-white">
              Commitments
            </h1>
          </div>
          <dl className="grid grid-cols-3 gap-3 text-right">
            <Metric label="Live" value={liveCount.toString()} tone="text-amber-300" />
            <Metric label="Needs PO" value={needsPoCount.toString()} tone={needsPoCount > 0 ? "text-red-300" : "text-green-300"} />
            <Metric label="Committed" value={formatDollars(committedValue) ?? "$0"} />
          </dl>
        </header>

        {windowed ? (
          <p className="text-xs text-muted">
            These three read every commitment. The lists below show the{" "}
            {commitments.length} most recently updated, so an older booking is
            counted above without appearing in them.
          </p>
        ) : null}

        <nav className="grid gap-2 sm:grid-cols-4">
          <PillarLink href="/app/locations" title="Locations" detail="Where to shoot" />
          <PillarLink href="/app/vendors" title="Vendors" detail="Track record" />
          <PillarLink href="/app/vendors/quotes" title="Quotes" detail="Compare vendor prices" />
          <PillarLink href="/app/financials/procurement" title="Bills" detail="What you owe vendors" active />
        </nav>

        {commitments.length === 0 ? (
          <EmptyCommitmentState vendors={vendorOptions} projects={projectOptions} />
        ) : (
          <section className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_330px]">
            <div className="space-y-8">
              {vendorOptions.length > 0 && projectOptions.length > 0 && (
                <BookVendorForm vendors={vendorOptions} projects={projectOptions} />
              )}
              <CommitmentGroup
                title="Live Commitments"
                detail="Booked and active vendors that need spend sequence, PO coverage, and production readiness checks."
                commitments={liveCommitments}
                emptyTitle="No live commitments."
                emptyDetail="Booked quotes will appear here once production spend is authorized."
              />
              <CommitmentGroup
                title="Fulfilled Bookings"
                detail="Completed commitments that should feed reliability and payout history."
                commitments={fulfilledCommitments}
                emptyTitle="No fulfilled commitments yet."
                emptyDetail="Vendor closeout history will appear here after wrap."
              />
              <CommitmentGroup
                title="Cancelled Commitments"
                detail="Cancelled vendor paths kept as a record for sourcing risk."
                commitments={cancelledCommitments}
                emptyTitle="No cancelled commitments."
                emptyDetail="Cancelled paths will appear here when a vendor path is intentionally abandoned."
              />
            </div>

            <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
              <section className="border-y border-card-border/35 py-5">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Commitment Guidance
                </p>
                <div className="mt-4 space-y-4">
                  <Guidance title="Quote" detail="Keep quote context attached before booking becomes spend pressure." tone="text-steel" />
                  <Guidance title="PO" detail="Anything booked without a PO has no approved price on paper." tone="text-amber-300" />
                  <Guidance title="Notes" detail="Fulfilled commitments should capture reliability, overages, and producer preference." tone="text-green-300" />
                </div>
              </section>
              <section className="border-y border-card-border/35 py-5">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Workflow
                </p>
                <div className="mt-4 grid gap-2">
                  <QuietLink href="/app/vendors/quotes">Compare quotes</QuietLink>
                  <QuietLink href="/app/vendors/purchase-orders">Authorize PO</QuietLink>
                  <QuietLink href="/app/vendors/invoices">Match invoices</QuietLink>
                  <QuietLink href="/app/financials/procurement">Bills</QuietLink>
                </div>
              </section>
            </aside>
          </section>
        )}
    </AdminPaperPage>
  );
}

function CommitmentGroup({
  title,
  detail,
  commitments,
  emptyTitle,
  emptyDetail,
}: {
  title: string;
  detail: string;
  commitments: CommitmentWithIntel[];
  emptyTitle: string;
  emptyDetail: string;
}) {
  return (
    <section>
      <div className="border-b border-card-border/30 pb-3">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {title}
        </p>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">{detail}</p>
      </div>
      <div className="mt-3 grid gap-3">
        {commitments.length === 0 ? (
          <div className="border-y border-card-border/35 py-5">
            <p className="text-sm text-steel">{emptyTitle}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{emptyDetail}</p>
          </div>
        ) : (
          commitments.map((commitment) => <CommitmentCard key={commitment.id} commitment={commitment} />)
        )}
      </div>
    </section>
  );
}

function CommitmentCard({ commitment }: { commitment: CommitmentWithIntel }) {
  const lane = simplifyVendorLane(commitment.vendor);
  const bestFor = vendorBestFor(commitment.vendor).slice(0, 2);
  const trust = vendorTrustSignals(commitment.vendor, commitment.vendor._count).slice(0, 2);
  const poTotal = commitment.purchaseOrders.reduce((sum, po) => sum + po.amount, 0);
  const poRead = commitment.purchaseOrders.length === 0 ? "PO not issued" : `${commitment.purchaseOrders.length} PO / ${formatDollars(poTotal)}`;
  const needsPo = commitment.purchaseOrders.length === 0 && commitment.status !== "cancelled";
  const recommendation = needsPo
    ? "Issue PO coverage before invoices or shoot pressure arrive."
    : commitment.status === "fulfilled"
      ? "Capture closeout notes and vendor preference for future sourcing."
      : "Keep dates, PO cap, and production readiness in sequence.";

  return (
    <div className="grid gap-4 rounded-sm border border-card-border/35 bg-white/[0.015] p-4 transition-colors hover:border-white/25 lg:grid-cols-[minmax(0,1fr)_210px_130px]">
      <Link
        href={`/app/production/projects/${commitment.project.id}?tab=budget&panel=build`}
        className="group min-w-0"
      >
        <div className="flex flex-wrap gap-2">
          <Chip>{lane}</Chip>
          <Chip>{commitment.project.title}</Chip>
          <Chip>{poRead}</Chip>
        </div>
        <h3 className="mt-3 text-base font-medium text-steel group-hover:text-white">
          {commitment.vendor.name}
          <ExampleRecordTag recordId={commitment.id} />
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-chrome">{commitment.description}</p>
        <p className="mt-2 text-xs leading-relaxed text-muted">{recommendation}</p>
      </Link>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <Signal title="Best For" items={bestFor} />
        <Signal title="Track record" items={trust} tone="text-green-300" />
      </div>
      <div className="flex flex-col gap-3 lg:items-end">
        <VendorCommitmentStatusChip status={commitment.status} />
        <p className="font-[family-name:var(--font-heading)] text-xl text-steel tabular-nums">{formatDollars(commitment.rate) ?? "Rate TBD"}</p>
        <p className="text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {[commitment.startDate?.toISOString().slice(0, 10), commitment.endDate?.toISOString().slice(0, 10)].filter(Boolean).join(" - ") || "Dates TBD"}
        </p>
        {/*
          The way into the booking itself: its POs, how much of the agreed rate
          they actually authorize, and the lifecycle controls. The card headline
          still opens the project budget, which is what the queue is scanned for.
        */}
        <Link
          href={`/app/vendors/commitments/${commitment.id}`}
          className="rounded-sm border border-card-border/40 px-3 py-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-white/25 hover:text-steel font-[family-name:var(--font-heading)]"
        >
          Open commitment
        </Link>
        {needsPo && (
          <IssuePurchaseOrderButton
            commitmentId={commitment.id}
            suggestedAmountDollars={commitment.rate}
          />
        )}
      </div>
    </div>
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
 * Booking a vendor is something a producer does directly, with or without a
 * quote behind it. The old copy claimed commitments "appear after a quote is
 * authorized" and sent the reader to the quotes page, which was itself empty
 * with no way to create anything. Both halves of that were wrong.
 */
function EmptyCommitmentState({
  vendors,
  projects,
}: {
  vendors: { id: string; name: string }[];
  projects: { id: string; name: string }[];
}) {
  return (
    <div className="space-y-5 border-y border-card-border/35 py-10">
      <div>
        <p className="font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
          No vendors booked yet.
        </p>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          A booking is a vendor you have committed to a project: what they are doing, for how much, on which
          days. It carries the spend onto the project budget, it is what a purchase order authorizes, and it is
          what a vendor invoice gets checked against. You can book directly, or convert a quote you already
          logged.
        </p>
      </div>
      {vendors.length === 0 ? (
        <UpstreamNotice
          title="You need a vendor before you can book one."
          detail="A booking names the company doing the work. Add that company first, then come back and book it to a project."
          actionLabel="Add a vendor"
          href="/app/vendors/new"
        />
      ) : projects.length === 0 ? (
        <UpstreamNotice
          title="You need a project before you can book a vendor."
          detail="Vendor spend is tracked per project, so a booking has to land on one. Create the project first, then book the vendor to it."
          actionLabel="Create a project"
          href="/app/production/projects/new"
        />
      ) : (
        <BookVendorForm vendors={vendors} projects={projects} defaultOpen />
      )}
    </div>
  );
}
