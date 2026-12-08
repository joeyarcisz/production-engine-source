import { prisma } from "@/lib/prisma";
import Link from "next/link";
import VendorPaymentStatusChip from "@/components/admin/VendorPaymentStatusChip";
import { formatDollars, simplifyVendorLane, vendorTrustSignals } from "@/lib/resource-intelligence";
import type { Vendor, VendorCategory, VendorPaymentState } from "@prisma/client";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { formatAdminDateIso } from "@/lib/dates";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import LogVendorInvoiceForm, {
  type InvoiceablePurchaseOrder,
} from "@/components/vendors/LogVendorInvoiceForm";
import { UpstreamNotice } from "@/components/vendors/CreatePanel";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EXCLUDE_EXAMPLE_PROJECT_WHERE } from "@/lib/example-project";

export const metadata = { title: "Vendor invoices · Production Engine" };

export const dynamic = "force-dynamic";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

type VendorForIntel = Vendor & {
  categoryRef: Pick<VendorCategory, "id" | "name" | "slug"> | null;
  _count: { quotes: number; commitments: number; invoices: number };
};

type InvoiceWithIntel = {
  id: string;
  invoiceNumber: string;
  invoiceDate: Date;
  dueDate: Date | null;
  amount: number;
  vendor: VendorForIntel;
  paymentStatus: { state: VendorPaymentState } | null;
  purchaseOrder: {
    id: string;
    number: string;
    amount: number;
    status: string;
    project: { id: string; title: string } | null;
    commitment: { description: string };
  };
};

function daysUntil(date: Date | null): number | null {
  if (!date) return null;
  return Math.ceil((date.getTime() - Date.now()) / MS_PER_DAY);
}

/**
 * How many vendor invoices the lists render. The header metrics read every
 * invoice regardless; this is a list size, not an answer.
 */
const INVOICE_TABLE_WINDOW = 100;

export default async function InvoicesQueue() {
  const data = await runPageInTenantScope(async () => {
    const rows = await Promise.all([
    prisma.vendorInvoice.findMany({
      include: {
        vendor: {
          include: {
            vendorCategory: { select: { id: true, name: true, slug: true } },
            _count: { select: { quotes: true, commitments: true, invoices: true } },
          },
        },
        paymentStatuses: { orderBy: { updatedAt: "desc" }, take: 1 },
        purchaseOrder: {
          select: {
            id: true,
            number: true,
            amountCents: true,
            status: true,
            project: { select: { id: true, name: true } },
            commitment: { select: { description: true } },
          },
        },
      },
      orderBy: { invoiceDate: "desc" },
      take: INVOICE_TABLE_WINDOW,
    }),
    // The four header numbers, read over every vendor invoice rather than over
    // the window above. They used to be derived from the same hundred rows that
    // fill the lists, so a workspace past that many understated its exposure
    // and could report "Overdue: 0" while an invoice went unpaid past its due
    // date outside the window. Paid state is the latest status row rather than
    // a column, so this needs rows; two integers, a date and one enum each is
    // what keeps the read narrow enough to run over the whole table. Fixture
    // invoices are training data, not spend, so they are dropped the same way
    // every other money aggregate on this page drops them.
    prisma.vendorInvoice.findMany({
      where: {
        purchaseOrder: {
          project: { deletedAt: null, ...EXCLUDE_EXAMPLE_PROJECT_WHERE },
        },
      },
      select: {
        id: true,
        amountCents: true,
        dueDate: true,
        paymentStatuses: {
          orderBy: { updatedAt: "desc" },
          take: 1,
          select: { state: true },
        },
      },
    }),
    // Raw total for the windowing note, matched to what the (unfiltered) list
    // above can return. exposureRows above now excludes fixture invoices for
    // the KPI, so it can't double as the true row count anymore.
    prisma.vendorInvoice.count(),
    // POs that can still take an invoice. The API rejects cancelled and
    // fully-invoiced orders, so offering them here would be a dead control.
    prisma.purchaseOrder.findMany({
      where: {
        project: { deletedAt: null },
        status: { in: ["issued", "partially_invoiced"] },
      },
      select: {
        id: true,
        number: true,
        amountCents: true,
        project: { select: { name: true } },
        commitment: { select: { vendor: { select: { name: true } } } },
        invoices: { select: { amountCents: true } },
      },
      orderBy: { issuedAt: "desc" },
      take: 200,
    }),
    ]);
    // Resolved here, inside tenant scope, where the tenant's wall-clock zone
    // is readable. Seeding the invoice-date field in the browser instead
    // would render the UTC day, which after early evening is tomorrow.
    return { rows, todayIso: formatAdminDateIso(new Date()) };
  });
  if (!data) redirect("/sign-in");
  const [rawInvoices, exposureRows, totalInvoiceCount, rawInvoiceableOrders] = data.rows;
  const invoiceableOrders: InvoiceablePurchaseOrder[] = rawInvoiceableOrders.map((order) => {
    // Integer cents all the way through the subtraction; one divide at the
    // display boundary, so the remainder cannot drift by a cent.
    const invoicedCents = order.invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0);
    const remainingCents = Math.max(0, order.amountCents - invoicedCents);
    return {
      id: order.id,
      number: order.number,
      vendorName: order.commitment.vendor.name,
      projectName: order.project.name,
      authorizedDollars: order.amountCents / 100,
      remainingDollars: remainingCents / 100,
    };
  });
  const invoices: InvoiceWithIntel[] = rawInvoices.map(({ vendor, purchaseOrder, paymentStatuses, ...invoice }) => ({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
    amount: invoice.amountCents / 100,
    paymentStatus: paymentStatuses[0] ?? null,
    vendor: {
      ...vendor,
      category: vendor.category ?? vendor.vendorCategory?.name ?? "Uncategorized",
      categoryRef: vendor.vendorCategory,
    },
    purchaseOrder: {
      id: purchaseOrder.id,
      number: purchaseOrder.number,
      amount: purchaseOrder.amountCents / 100,
      status: purchaseOrder.status,
      project: purchaseOrder.project ? { id: purchaseOrder.project.id, title: purchaseOrder.project.name } : null,
      commitment: purchaseOrder.commitment,
    },
  }));

  // The header numbers describe the workspace. The lists below describe the
  // window, which is what a list is for; the note under the header says so when
  // the two can differ.
  const allUnpaid = exposureRows.filter(
    (invoice) => invoice.paymentStatuses[0]?.state !== "paid",
  );
  const unpaidCount = allUnpaid.length;
  const overdueCount = allUnpaid.filter((invoice) => {
    const days = daysUntil(invoice.dueDate);
    return days !== null && days < 0;
  }).length;
  const readyCount = allUnpaid.filter(
    (invoice) => invoice.paymentStatuses[0]?.state === "scheduled",
  ).length;
  const totalUnpaid =
    allUnpaid.reduce((sum, invoice) => sum + invoice.amountCents, 0) / 100;
  const windowed = totalInvoiceCount > invoices.length;

  const unpaid = invoices.filter((invoice) => invoice.paymentStatus?.state !== "paid");
  const overdue = unpaid.filter((invoice) => {
    const days = daysUntil(invoice.dueDate);
    return days !== null && days < 0;
  });
  const ready = unpaid.filter((invoice) => invoice.paymentStatus?.state === "scheduled");

  return (
    <AdminPaperPage width="wide">
        <header className="grid gap-6 border-b border-card-border/35 pb-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-end">
          <div>
            <h1 className="font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.14em] text-white">
              Vendor Invoices
            </h1>
          </div>
          <dl className="grid grid-cols-4 gap-3 text-right">
            <Metric label="Unpaid" value={unpaidCount.toString()} tone="text-amber-300" />
            <Metric label="Overdue" value={overdueCount.toString()} tone={overdueCount > 0 ? "text-red-300" : "text-green-300"} />
            <Metric label="Ready" value={readyCount.toString()} tone="text-green-300" />
            <Metric label="Owed" value={formatDollars(totalUnpaid) ?? "$0"} />
          </dl>
        </header>

        {windowed ? (
          <p className="text-xs text-muted">
            These four read every vendor invoice. The lists below show the{" "}
            {invoices.length} most recent, so an older invoice is counted above
            without appearing in them.
          </p>
        ) : null}

        <nav className="grid gap-2 sm:grid-cols-4">
          <PillarLink href="/app/locations" title="Locations" detail="Where to shoot" />
          <PillarLink href="/app/vendors" title="Vendors" detail="Track record" />
          <PillarLink href="/app/vendors/quotes" title="Quotes" detail="Compare vendor prices" />
          <PillarLink href="/app/financials/procurement" title="Bills" detail="What you owe vendors" active />
        </nav>

        {invoices.length === 0 ? (
          <EmptyInvoiceState purchaseOrders={invoiceableOrders} todayIso={data.todayIso} />
        ) : (
          <section className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_330px]">
            <div className="space-y-8">
              {invoiceableOrders.length > 0 && (
                <LogVendorInvoiceForm purchaseOrders={invoiceableOrders} todayIso={data.todayIso} />
              )}
              <InvoiceGroup
                title="Payments Due"
                detail="Overdue or unpaid invoices that can affect vendor trust and future sourcing."
                invoices={overdue.length > 0 ? overdue : unpaid}
                emptyTitle="No payments due."
                emptyDetail="Unpaid and overdue invoices are currently clear."
              />
              <InvoiceGroup
                title="Payment-Ready"
                detail="Invoices approved or already sent that should stay matched to the PO sequence."
                invoices={ready}
                emptyTitle="No payment-ready invoices."
                emptyDetail="Approved vendor payables will appear here before release."
              />
              <InvoiceGroup
                title="Paid Invoices"
                detail="Paid invoices retained as vendor payout history."
                invoices={invoices.filter((invoice) => invoice.paymentStatus?.state === "paid")}
                emptyTitle="No paid invoices yet."
                emptyDetail="Paid vendor records will appear here after release."
              />
            </div>

            <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
              <section className="border-y border-card-border/35 py-5">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Payables Guidance
                </p>
                <div className="mt-4 space-y-4">
                  <Guidance title="Match" detail="Invoices should stay connected to PO cap and project commitment." tone="text-green-300" />
                  <Guidance title="Overdue" detail="Overdue payments damage vendor trust and rush availability." tone="text-red-300" />
                  <Guidance title="History" detail="How paying them went tells you whether to book them again." tone="text-steel" />
                </div>
              </section>
              <section className="border-y border-card-border/35 py-5">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Workflow
                </p>
                <div className="mt-4 grid gap-2">
                  <QuietLink href="/app/vendors/purchase-orders">Review POs</QuietLink>
                  <QuietLink href="/app/vendors/commitments">Review commitments</QuietLink>
                  <QuietLink href="/app/financials/procurement">Bills</QuietLink>
                </div>
              </section>
            </aside>
          </section>
        )}
    </AdminPaperPage>
  );
}

function InvoiceGroup({
  title,
  detail,
  invoices,
  emptyTitle,
  emptyDetail,
}: {
  title: string;
  detail: string;
  invoices: InvoiceWithIntel[];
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
        {invoices.length === 0 ? (
          <div className="border-y border-card-border/35 py-5">
            <p className="text-sm text-steel">{emptyTitle}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{emptyDetail}</p>
          </div>
        ) : (
          invoices.map((invoice) => <InvoiceCard key={invoice.id} invoice={invoice} />)
        )}
      </div>
    </section>
  );
}

function InvoiceCard({ invoice }: { invoice: InvoiceWithIntel }) {
  const lane = simplifyVendorLane(invoice.vendor);
  const state = invoice.paymentStatus?.state ?? "pending";
  const dueDays = daysUntil(invoice.dueDate);
  const overdue = dueDays !== null && dueDays < 0 && state !== "paid";
  const trust = vendorTrustSignals(invoice.vendor, invoice.vendor._count).slice(0, 2);
  const poMatch = invoice.amount > invoice.purchaseOrder.amount ? "Exceeds PO" : "Matched to PO";
  const recommendation = overdue
    ? "Resolve payment path to protect vendor trust and future rush availability."
    : state === "scheduled"
      ? "Ready for payment release once treasury timing is confirmed."
      : state === "paid"
        ? "Retain as clean payout history for future vendor confidence."
        : "Confirm approval and PO reconciliation before payment movement.";

  return (
    <Link
      href={invoice.purchaseOrder.project ? `/app/production/projects/${invoice.purchaseOrder.project.id}?tab=budget&panel=deliver` : "/app/vendors/invoices"}
      className={`group grid gap-4 rounded-sm border p-4 transition-colors hover:border-white/25 lg:grid-cols-[minmax(0,1fr)_210px_130px] ${
        overdue ? "border-red-500/25 bg-red-500/[0.035]" : "border-card-border/35 bg-white/[0.015]"
      }`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap gap-2">
          <Chip>{lane}</Chip>
          <Chip>{invoice.purchaseOrder.number}</Chip>
          <Chip>{invoice.purchaseOrder.project?.title ?? "No project"}</Chip>
        </div>
        <h3 className="mt-3 text-base font-medium text-steel group-hover:text-white">
          {invoice.vendor.name}
          <ExampleRecordTag recordId={invoice.id} />
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-chrome">{invoice.invoiceNumber} / {invoice.purchaseOrder.commitment.description}</p>
        <p className="mt-2 text-xs leading-relaxed text-muted">{recommendation}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <Signal title="PO Match" items={[poMatch, `PO ${formatDollars(invoice.purchaseOrder.amount)}`]} tone={poMatch === "Exceeds PO" ? "text-red-300" : "text-green-300"} />
        <Signal title="Track record" items={trust} tone="text-green-300" />
      </div>
      <div className="flex flex-col gap-3 lg:items-end">
        <VendorPaymentStatusChip state={state} />
        <p className="font-[family-name:var(--font-heading)] text-xl text-steel tabular-nums">{formatDollars(invoice.amount)}</p>
        <p className={`text-right text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${overdue ? "text-red-300" : "text-muted"}`}>
          {invoice.dueDate ? (overdue ? `${Math.abs(dueDays ?? 0)}d late` : dueDays === 0 ? "Due today" : `Due in ${dueDays}d`) : "No due date"}
        </p>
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
 * A vendor invoice is downstream of a PO: POST /api/vendor-invoices requires
 * a purchaseOrderId, because an invoice with no authorization behind it is
 * the exact thing the PO cap exists to catch.
 *
 * The old copy said payables "appear after a PO-backed invoice is logged",
 * which describes the record rather than telling anyone how to log one, and
 * sent the reader to a purchase-orders page that was also empty. Both are
 * fixed: a producer logs the invoice here, and the fallback link now leads to
 * a page that can issue a PO.
 */
function EmptyInvoiceState({
  purchaseOrders,
  todayIso,
}: {
  purchaseOrders: InvoiceablePurchaseOrder[];
  todayIso: string;
}) {
  return (
    <div className="space-y-5 border-y border-card-border/35 py-10">
      <div>
        <p className="font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
          No vendor invoices yet.
        </p>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          Log each invoice a vendor sends against the purchase order that authorized it. That is what turns an
          open PO into a closed one, what surfaces a vendor billing above the cap, and what tracks who is still
          waiting to be paid.
        </p>
      </div>
      {purchaseOrders.length === 0 ? (
        <UpstreamNotice
          title="No purchase order is open to receive one."
          detail="An invoice is matched to the PO that authorized the spend, so the PO has to exist first. Issue one against a vendor booking, then log the invoice against it."
          actionLabel="Issue a purchase order"
          href="/app/vendors/purchase-orders"
        />
      ) : (
        <LogVendorInvoiceForm purchaseOrders={purchaseOrders} todayIso={todayIso} defaultOpen />
      )}
    </div>
  );
}
