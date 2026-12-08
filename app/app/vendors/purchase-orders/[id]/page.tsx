import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import PurchaseOrderStatusChip from "@/components/admin/PurchaseOrderStatusChip";
import VendorPaymentStatusChip from "@/components/admin/VendorPaymentStatusChip";
import PaymentAdvance from "@/components/vendors/PaymentAdvance";
import PurchaseOrderActions from "@/components/vendors/PurchaseOrderActions";
import ReceiveInvoiceForm from "@/components/vendors/ReceiveInvoiceForm";
import VendorInvoiceQuickBooksButton from "@/components/vendors/VendorInvoiceQuickBooksButton";
import {
  Crumb,
  EmptyStrip,
  Fact,
  FactList,
  Panel,
  QuietLink,
  RecordHeader,
  formatDay,
  formatMoney,
} from "@/components/vendors/ProcurementKit";

export const metadata = { title: "Purchase order · Production Engine" };

export const dynamic = "force-dynamic";

/**
 * The PO record: what was authorized, what has been invoiced against it, and
 * what is left. Until this page existed a producer could issue a PO from the
 * queue and then had no way to open it again, so the authorization was
 * write-only and the overage on it was invisible.
 *
 * Money is stored in cents and rendered in dollars, so every amount is divided
 * once here and passed on as dollars. `issuedByUser` is fetched separately
 * because PurchaseOrder carries `issuedByUserId` without a relation, and
 * AuthUser is global rather than tenant-scoped.
 */
async function PurchaseOrderRecord({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const po = await prisma.purchaseOrder.findFirst({
    where: { id },
    include: {
      project: { select: { id: true, name: true } },
      commitment: {
        select: {
          id: true,
          description: true,
          vendor: { select: { id: true, name: true } },
        },
      },
      invoices: {
        orderBy: { invoiceDate: "desc" },
        include: {
          paymentStatuses: { select: { id: true, state: true } },
        },
      },
    },
  });
  if (!po) notFound();

  const bankMatches = po.invoices.length
    ? await prisma.plaidTransaction.findMany({
        where: { removedAt: null, matchedVendorInvoiceId: { in: po.invoices.map((invoice) => invoice.id) } },
        select: { matchedVendorInvoiceId: true, name: true, date: true },
      })
    : [];
  const bankMatchByInvoiceId = new Map(bankMatches.map((t) => [t.matchedVendorInvoiceId as string, t]));

  const issuedBy = po.issuedByUserId
    ? await prisma.authUser.findUnique({
        where: { id: po.issuedByUserId },
        select: { name: true, email: true },
      })
    : null;

  // Lines the invoice can be coded to: this PO's own project only.
  const budgetLines = await prisma.budgetLineItem.findMany({
    where: { budget: { projectId: po.project.id } },
    select: { id: true, category: true, description: true },
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
  });

  const authorized = po.amountCents / 100;
  const invoiced = po.invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0) / 100;
  const remaining = authorized - invoiced;
  const isOver = remaining < 0;
  const canReceive = po.status !== "cancelled" && po.status !== "fully_invoiced";

  return (
    <AdminPaperPage width="standard">
      <Crumb href="/app/vendors/purchase-orders">Purchase orders</Crumb>

      <RecordHeader
        eyebrow={`Purchase order ${po.number}`}
        title={po.commitment.vendor.name}
        status={<PurchaseOrderStatusChip status={po.status} />}
        summary={po.commitment.description}
      />

      <FactList>
        <Fact
          label="Project"
          value={
            <Link
              href={`/app/production/projects/${po.project.id}?tab=budget&panel=build`}
              className="text-steel underline-offset-4 hover:text-white hover:underline"
            >
              {po.project.name}
            </Link>
          }
        />
        <Fact
          label="Commitment"
          value={
            <Link
              href={`/app/vendors/commitments/${po.commitment.id}`}
              className="text-steel underline-offset-4 hover:text-white hover:underline"
            >
              Open the commitment
            </Link>
          }
        />
        <Fact label="Authorized" value={formatMoney(authorized) ?? "Not set"} />
        <Fact label="Invoiced" value={formatMoney(invoiced) ?? "$0.00"} />
        <Fact
          label={isOver ? "Over by" : "Left to invoice"}
          value={
            <span className={isOver ? "text-red-300" : undefined}>
              {formatMoney(Math.abs(remaining))}
            </span>
          }
        />
        <Fact
          label="Issued"
          value={`${formatDay(po.issuedAt)} by ${issuedBy?.name || issuedBy?.email || "unknown"}`}
        />
      </FactList>

      <Panel title="Invoices against this PO">
        {po.invoices.length === 0 ? (
          <EmptyStrip>Nothing invoiced against this PO yet.</EmptyStrip>
        ) : (
          <div className="divide-y divide-card-border/25 border-y border-card-border/35">
            {po.invoices.map((invoice) => {
              const payment = invoice.paymentStatuses[0] ?? null;
              const bankMatch = bankMatchByInvoiceId.get(invoice.id) ?? null;
              return (
                <div
                  key={invoice.id}
                  className="grid gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_110px_110px_auto] sm:items-center"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-steel">
                      {invoice.invoiceNumber}
                    </span>
                    <span className="block text-[11px] text-muted">
                      Dated {formatDay(invoice.invoiceDate)}
                      {invoice.dueDate ? ` / due ${formatDay(invoice.dueDate)}` : ""}
                    </span>
                    {bankMatch && (
                      <span className="block text-[11px] text-muted">
                        Paid from bank: {bankMatch.name}, {formatDay(bankMatch.date)}
                      </span>
                    )}
                  </span>
                  <VendorPaymentStatusChip state={payment?.state ?? "pending"} />
                  <span className="text-sm text-steel tabular-nums sm:text-right">
                    {formatMoney(invoice.amountCents / 100)}
                  </span>
                  {payment && <PaymentAdvance invoiceId={invoice.id} state={payment.state} />}
                  <div className="sm:col-span-4">
                    <VendorInvoiceQuickBooksButton
                      invoiceId={invoice.id}
                      qbBillId={invoice.qbBillId}
                      qbBillSyncStatus={invoice.qbBillSyncStatus}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {canReceive && (
        <Panel title="Log a vendor invoice">
          {po.invoices.length === 0 ? (
            <ReceiveInvoiceForm purchaseOrderId={po.id} budgetLines={budgetLines} remaining={remaining} />
          ) : (
            <details>
              <summary className="cursor-pointer list-none text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel font-[family-name:var(--font-heading)]">
                Log another invoice
              </summary>
              <div className="mt-4">
                <ReceiveInvoiceForm purchaseOrderId={po.id} budgetLines={budgetLines} remaining={remaining} />
              </div>
            </details>
          )}
        </Panel>
      )}

      {po.notes && (
        <Panel title="Notes">
          <p className="text-sm leading-relaxed text-chrome">{po.notes}</p>
        </Panel>
      )}

      {canReceive && (
        <Panel
          title="Authorization"
          action={
            <QuietLink href={`/app/vendors/${po.commitment.vendor.id}`}>Vendor record</QuietLink>
          }
        >
          <PurchaseOrderActions purchaseOrderId={po.id} />
        </Panel>
      )}
    </AdminPaperPage>
  );
}

export default async function Scoped(...args: Parameters<typeof PurchaseOrderRecord>) {
  const rendered = await runPageInTenantScope(() => PurchaseOrderRecord(...args));
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
