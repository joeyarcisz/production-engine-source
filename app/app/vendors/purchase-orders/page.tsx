import { prisma } from "@/lib/prisma";
import Link from "next/link";
import PurchaseOrderStatusChip from "@/components/admin/PurchaseOrderStatusChip";
import { formatDollars, simplifyVendorLane, vendorTrustSignals } from "@/lib/resource-intelligence";
import type { Vendor, VendorCategory } from "@prisma/client";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import CancelPurchaseOrderButton from "@/components/admin/CancelPurchaseOrderButton";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EXCLUDE_EXAMPLE_PROJECT_WHERE } from "@/lib/example-project";
import IssuePurchaseOrderForm, {
  type UncoveredCommitment,
} from "@/components/vendors/IssuePurchaseOrderForm";
import { UpstreamNotice } from "@/components/vendors/CreatePanel";

export const metadata = { title: "Purchase orders · Production Engine" };

export const dynamic = "force-dynamic";

type VendorForIntel = Vendor & {
  categoryRef: Pick<VendorCategory, "id" | "name" | "slug"> | null;
  _count: { quotes: number; commitments: number; invoices: number };
};

type PurchaseOrderWithIntel = {
  id: string;
  number: string;
  status: string;
  amount: number;
  issuedAt: Date;
  project: { id: string; title: string };
  commitment: {
    description: string;
    vendor: VendorForIntel;
  };
  invoices: Array<{ amount: number; invoiceNumber: string; dueDate: Date | null }>;
};

/**
 * How many purchase orders the table renders. The header metrics above it read
 * every PO regardless; this is a table size, not an answer.
 */
const PO_TABLE_WINDOW = 100;

export default async function PurchaseOrdersQueue() {
  const data = await runPageInTenantScope(() => Promise.all([
    prisma.purchaseOrder.findMany({
      where: {
        project: { deletedAt: null },
      },
      include: {
        commitment: {
          include: {
            vendor: {
              include: {
                vendorCategory: { select: { id: true, name: true, slug: true } },
                _count: { select: { quotes: true, commitments: true, invoices: true } },
              },
            },
          },
        },
        project: { select: { id: true, name: true } },
        invoices: { select: { amountCents: true, invoiceNumber: true, dueDate: true } },
      },
      orderBy: { issuedAt: "desc" },
      take: PO_TABLE_WINDOW,
    }),
    // The four numbers in the header, each read over every purchase order the
    // workspace has rather than over the window above. They used to be summed
    // from the same hundred rows that fill the table, so a workspace past that
    // many understated its authorized spend, understated what had been
    // invoiced against it, and, worst of the four, reported "Over: 0" while
    // an over-invoiced PO sat outside the window. A warning light wired to the
    // newest hundred rows is not a warning light.
    prisma.purchaseOrder.aggregate({
      _sum: { amountCents: true },
      where: { project: { deletedAt: null, ...EXCLUDE_EXAMPLE_PROJECT_WHERE } },
    }),
    prisma.vendorInvoice.aggregate({
      _sum: { amountCents: true },
      where: {
        purchaseOrder: {
          project: { deletedAt: null, ...EXCLUDE_EXAMPLE_PROJECT_WHERE },
        },
      },
    }),
    prisma.purchaseOrder.count({
      where: {
        project: { deletedAt: null, ...EXCLUDE_EXAMPLE_PROJECT_WHERE },
        status: { in: ["issued", "partially_invoiced"] },
      },
    }),
    // Over-authorization is a comparison, not a column, so it needs rows. Two
    // integers each, which is what keeps this read narrow enough to run over
    // the whole table. Example fixtures are training data, not spend, so they
    // are dropped here the same way the sums above drop them.
    prisma.purchaseOrder.findMany({
      where: { project: { deletedAt: null, ...EXCLUDE_EXAMPLE_PROJECT_WHERE } },
      select: {
        id: true,
        amountCents: true,
        invoices: { select: { amountCents: true } },
      },
    }),
    // Raw total for the windowing note, matched to what the (unfiltered) list
    // above can return. coverageRows above excludes examples for the KPI, so
    // it no longer tracks the true row count and can't be reused here.
    prisma.purchaseOrder.count({ where: { project: { deletedAt: null } } }),
    // Bookings with no live PO behind them. A PO cannot be invented here: the
    // API requires a commitmentId, because a PO is the authorization of a
    // booking that already exists.
    prisma.vendorCommitment.findMany({
      where: {
        project: { deletedAt: null },
        status: { not: "cancelled" },
        purchaseOrders: { none: { status: { not: "cancelled" } } },
      },
      select: {
        id: true,
        description: true,
        rateCents: true,
        vendor: { select: { name: true } },
        project: { select: { name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
    }),
  ]));
  if (!data) redirect("/sign-in");
  const [
    rawOrders,
    authorizedTotal,
    invoicedTotal,
    openOrderCount,
    coverageRows,
    totalOrderCount,
    rawUncovered,
  ] = data;
  const uncoveredCommitments: UncoveredCommitment[] = rawUncovered.map((commitment) => ({
    id: commitment.id,
    description: commitment.description,
    vendorName: commitment.vendor.name,
    projectName: commitment.project.name,
    rateDollars: commitment.rateCents == null ? null : commitment.rateCents / 100,
  }));
  const orders: PurchaseOrderWithIntel[] = rawOrders.map(({ commitment, project, invoices, ...order }) => ({
    id: order.id,
    number: order.number,
    status: order.status,
    amount: order.amountCents / 100,
    issuedAt: order.issuedAt,
    project: { id: project.id, title: project.name },
    invoices: invoices.map((invoice) => ({ ...invoice, amount: invoice.amountCents / 100 })),
    commitment: {
      description: commitment.description,
      vendor: {
        ...commitment.vendor,
        category: commitment.vendor.category ?? commitment.vendor.vendorCategory?.name ?? "Uncategorized",
        categoryRef: commitment.vendor.vendorCategory,
      },
    },
  }));

  // The header numbers describe the workspace. The three lists below describe
  // the window, which is what a list is for; the note under the header says so
  // when the two can differ.
  const overAuthorizedCount = coverageRows.filter(
    (row) =>
      row.invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0) >
      row.amountCents,
  ).length;
  const authorizedValue = (authorizedTotal._sum.amountCents ?? 0) / 100;
  const invoicedValue = (invoicedTotal._sum.amountCents ?? 0) / 100;
  const windowed = totalOrderCount > orders.length;

  const overAuthorized = orders.filter((order) => invoiceTotal(order) > order.amount);
  const openOrders = orders.filter((order) => order.status === "issued" || order.status === "partially_invoiced");

  return (
    <AdminPaperPage width="wide">
        <header className="grid gap-6 border-b border-card-border/35 pb-6 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-end">
          <div>
            <h1 className="font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.14em] text-white">
              Purchase Orders
            </h1>
          </div>
          <dl className="grid grid-cols-4 gap-3 text-right">
            <Metric label="Open" value={openOrderCount.toString()} tone="text-amber-300" />
            <Metric label="Over" value={overAuthorizedCount.toString()} tone={overAuthorizedCount > 0 ? "text-red-300" : "text-green-300"} />
            <Metric label="Authorized" value={formatDollars(authorizedValue) ?? "$0"} />
            <Metric label="Invoiced" value={formatDollars(invoicedValue) ?? "$0"} />
          </dl>
        </header>

        {windowed ? (
          <p className="text-xs text-muted">
            These four read every purchase order. The lists below show the{" "}
            {orders.length} most recently issued, so a PO older than that is
            counted above without appearing in them.
          </p>
        ) : null}

        <nav className="grid gap-2 sm:grid-cols-4">
          <PillarLink href="/app/locations" title="Locations" detail="Where to shoot" />
          <PillarLink href="/app/vendors" title="Vendors" detail="Track record" />
          <PillarLink href="/app/vendors/quotes" title="Quotes" detail="Compare vendor prices" />
          <PillarLink href="/app/financials/procurement" title="Bills" detail="What you owe vendors" active />
        </nav>

        {orders.length === 0 ? (
          <EmptyPOState commitments={uncoveredCommitments} />
        ) : (
          <section className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_330px]">
            <div className="space-y-8">
              {uncoveredCommitments.length > 0 && (
                <IssuePurchaseOrderForm commitments={uncoveredCommitments} />
              )}
              <POGroup
                title="Over Authorized"
                detail="POs where invoices exceed or approach the authorized amount."
                orders={overAuthorized}
                emptyTitle="No over-authorized purchase orders."
                emptyDetail="Current purchase order caps are protecting the budget."
              />
              <POGroup
                title="Open Purchase Orders"
                detail="Issued and partially invoiced POs that still carry future vendor liability."
                orders={openOrders}
                emptyTitle="No open purchase orders."
                emptyDetail="Spend authorization is currently clear."
              />
              <POGroup
                title="Closed POs"
                detail="Fully invoiced or cancelled POs retained for procurement history."
                orders={orders.filter((order) => !openOrders.includes(order) && !overAuthorized.includes(order))}
                emptyTitle="No closed POs yet."
                emptyDetail="Closed PO records will appear after invoice reconciliation."
              />
            </div>

            <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
              <section className="border-y border-card-border/35 py-5">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Authorization Guidance
                </p>
                <div className="mt-4 space-y-4">
                  <Guidance title="Protect" detail="POs should cap vendor spend before invoice intake begins." tone="text-green-300" />
                  <Guidance title="Watch" detail="Over-authorized POs need producer review before additional payment." tone="text-red-300" />
                  <Guidance title="Sequence" detail="Open POs are future liabilities, not just admin records." tone="text-amber-300" />
                </div>
              </section>
              <section className="border-y border-card-border/35 py-5">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Workflow
                </p>
                <div className="mt-4 grid gap-2">
                  <QuietLink href="/app/vendors/commitments">Review commitments</QuietLink>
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

function invoiceTotal(order: PurchaseOrderWithIntel): number {
  return order.invoices.reduce((sum, invoice) => sum + invoice.amount, 0);
}

function POGroup({
  title,
  detail,
  orders,
  emptyTitle,
  emptyDetail,
}: {
  title: string;
  detail: string;
  orders: PurchaseOrderWithIntel[];
  emptyTitle: string;
  emptyDetail: string;
}) {
  return (
    <section>
      <div className="border-b border-card-border/30 pb-3">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">{title}</p>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">{detail}</p>
      </div>
      <div className="mt-3 grid gap-3">
        {orders.length === 0 ? (
          <div className="border-y border-card-border/35 py-5">
            <p className="text-sm text-steel">{emptyTitle}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{emptyDetail}</p>
          </div>
        ) : (
          orders.map((order) => <POCard key={order.id} order={order} />)
        )}
      </div>
    </section>
  );
}

function POCard({ order }: { order: PurchaseOrderWithIntel }) {
  const vendor = order.commitment.vendor;
  const lane = simplifyVendorLane(vendor);
  const invoiced = invoiceTotal(order);
  const remaining = order.amount - invoiced;
  const isOver = remaining < 0;
  const trust = vendorTrustSignals(vendor, vendor._count).slice(0, 2);
  const recommendation = isOver
    ? "Hold additional approvals until the authorization cap is reviewed."
    : order.invoices.length > 0
      ? "Invoice activity is underway; reconcile before expanding the PO."
      : "Vendor is authorized; keep invoice intake matched to this cap.";
  const cancellable = order.status === "issued" || order.status === "partially_invoiced";

  return (
    <div
      className={`grid gap-4 rounded-sm border p-4 transition-colors hover:border-white/25 lg:grid-cols-[minmax(0,1fr)_210px_130px] ${
        isOver ? "border-red-500/25 bg-red-500/[0.035]" : "border-card-border/35 bg-white/[0.015]"
      }`}
    >
      <Link
        href={`/app/production/projects/${order.project.id}?tab=budget&panel=build`}
        className="group min-w-0"
      >
        <div className="flex flex-wrap gap-2">
          <Chip>{order.number}</Chip>
          <Chip>{lane}</Chip>
          <Chip>{order.project.title}</Chip>
        </div>
        <h3 className="mt-3 text-base font-medium text-steel group-hover:text-white">
          {vendor.name}
          <ExampleRecordTag recordId={order.id} />
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-chrome">{order.commitment.description}</p>
        <p className="mt-2 text-xs leading-relaxed text-muted">{recommendation}</p>
      </Link>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <Signal title="Track record" items={trust} tone="text-green-300" />
        <Signal title="Invoice State" items={[`${order.invoices.length} invoice${order.invoices.length === 1 ? "" : "s"}`, isOver ? "Over authorization" : "Within cap"]} tone={isOver ? "text-red-300" : "text-steel"} />
      </div>
      <div className="flex flex-col gap-3 lg:items-end">
        <PurchaseOrderStatusChip status={order.status} />
        <p className="font-[family-name:var(--font-heading)] text-xl text-steel tabular-nums">{formatDollars(order.amount)}</p>
        <p className={`text-right text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${isOver ? "text-red-300" : "text-muted"}`}>
          {isOver ? `Over ${formatDollars(Math.abs(remaining))}` : `${formatDollars(remaining)} remaining`}
        </p>
        {/*
          The card's headline still opens the project budget, because that is
          the question the queue is usually scanned for. This is the way into
          the PO itself: what it authorized, what has been invoiced against it,
          and the form for logging the next invoice.
        */}
        <Link
          href={`/app/vendors/purchase-orders/${order.id}`}
          className="rounded-sm border border-card-border/40 px-3 py-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-white/25 hover:text-steel font-[family-name:var(--font-heading)]"
        >
          Open PO
        </Link>
        {cancellable && <CancelPurchaseOrderButton purchaseOrderId={order.id} />}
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
      <dd className={`mt-1 font-[family-name:var(--font-heading)] text-lg tabular-nums ${tone}`}>{value}</dd>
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
 * A PO is genuinely downstream. POST /api/purchase-orders requires a
 * commitmentId, so there is nothing honest to offer when no booking exists.
 *
 * What the old copy got wrong was where it sent you: "Review commitments" led
 * to a page that was also empty and offered only "Start sourcing", which led
 * to a third empty page. The link below still points at commitments, but that
 * page now carries its own booking form, so the path terminates in something
 * a producer can actually fill in.
 */
function EmptyPOState({ commitments }: { commitments: UncoveredCommitment[] }) {
  return (
    <div className="space-y-5 border-y border-card-border/35 py-10">
      <div>
        <p className="font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
          No purchase orders yet.
        </p>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          A purchase order caps what you owe a vendor on a booking you already made. Issue it before the invoice
          arrives and anything billed above the cap shows up here as a flag instead of getting paid quietly.
        </p>
      </div>
      {commitments.length === 0 ? (
        <UpstreamNotice
          title="No booking is waiting for one."
          detail="A purchase order authorizes a specific vendor booking, so the booking has to exist first. Book the vendor to a project, then issue the PO against it."
          actionLabel="Book a vendor"
          href="/app/vendors/commitments"
        />
      ) : (
        <IssuePurchaseOrderForm commitments={commitments} defaultOpen />
      )}
    </div>
  );
}
