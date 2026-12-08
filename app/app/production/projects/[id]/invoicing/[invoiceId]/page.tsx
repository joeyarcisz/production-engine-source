import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { formatInvoiceCents } from "@/lib/invoice-display";
import {
  deriveClientInvoiceDisplayStatus,
  summarizeInvoicePayments,
} from "@/lib/client-invoice-payment";
import { canMintPayLink, payLinkUrl } from "@/lib/client-invoice-pay-link";
import { getPaymentAccountView } from "@/lib/billing/connect";
import { getBillingAppUrl } from "@/lib/billing/stripe";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import InvoiceStatusTag from "@/components/admin/finance/InvoiceStatusTag";
import InvoiceLifecycleActions from "@/components/admin/finance/InvoiceLifecycleActions";
import InvoicePayLink from "@/components/admin/finance/InvoicePayLink";
import InvoiceQuickBooks from "@/components/admin/finance/InvoiceQuickBooks";
import InvoicePaymentForm from "@/components/admin/finance/InvoicePaymentForm";
import InvoicePaymentLedger from "@/components/admin/finance/InvoicePaymentLedger";
import BankDepositSuggestion from "@/components/admin/finance/BankDepositSuggestion";
import { loadDepositSuggestion } from "@/lib/plaid-finance-db";

export const metadata = { title: "Project invoice · Production Engine" };

/**
 * Absolute origin for an already-issued pay link, or null.
 *
 * getBillingAppUrl() throws when a production deployment has neither
 * NEXT_PUBLIC_APP_URL nor VERCEL_PROJECT_PRODUCTION_URL set. Letting that
 * escape would take down the whole invoice, line items and all, over a
 * variable that has nothing to do with reading one. The panel loses its copy
 * field and the mint POST reports the real configuration error.
 */
function payLinkOrigin(): string | null {
  try {
    return getBillingAppUrl();
  } catch {
    return null;
  }
}

/**
 * One client invoice: what it bills, who it bills, and the controls that move
 * it from draft to sent, then records receipts that derive paid state. This is
 * the surface that closes the loop; the
 * lifecycle PATCH route it drives had no UI caller at all, so an invoice could
 * be created and then never issued or collected from inside the product.
 *
 * Every amount arrives as integer cents and is divided exactly once, here, by
 * formatInvoiceCents().
 */
export default async function ProjectInvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string; invoiceId: string }>;
}) {
  const { id, invoiceId } = await params;
  const data = await runPageInTenantScope(async () => {
    const [invoice, config, depositAccount, bankDeposit] = await Promise.all([
      prisma.clientInvoice.findFirst({
        where: { id: invoiceId, projectId: id },
        include: {
          project: { select: { id: true, name: true } },
          contact: { select: { name: true, company: true, email: true } },
          lineItems: { orderBy: { sortOrder: "asc" } },
          payments: { orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }] },
        },
      }),
      prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
      // Read from the mirrored row, never from Stripe: an invoice page that
      // called a third-party API on every render would go down whenever
      // Stripe did, and the pay panel only needs to know whether to offer the
      // control.
      getPaymentAccountView(),
      // A deposit in the connected bank the matcher paired with this invoice.
      loadDepositSuggestion(invoiceId),
    ]);
    return { invoice, timeZone: config?.ianaTimezone || "UTC", depositAccount, bankDeposit };
  });
  if (data === null) redirect("/sign-in");
  const invoice = data.invoice;
  if (!invoice) notFound();
  const payment = summarizeInvoicePayments(invoice.totalCents, invoice.payments);
  const displayStatus = deriveClientInvoiceDisplayStatus({
    status: invoice.status,
    receivedCents: payment.receivedCents,
    balanceCents: payment.balanceCents,
    dueAt: invoice.dueAt,
    now: new Date(),
    timeZone: data.timeZone,
  });

  const payLinkBase = payLinkOrigin();

  const dateFormat: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: data.timeZone,
  };
  const timeline = [
    { label: "Issued", value: invoice.issuedAt },
    { label: "Due", value: invoice.dueAt },
    {
      label: "Paid",
      value: payment.balanceCents === 0 ? payment.latestActiveReceiptAt : null,
    },
    { label: "Voided", value: invoice.voidedAt },
  ].filter((row) => row.value !== null);

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title={invoice.number}
        summary={`Client invoice for ${invoice.project.name}.`}
        meta={<InvoiceStatusTag status={displayStatus} />}
        action={
          <a
            href={`/api/production/projects/${invoice.projectId}/invoices/${invoice.id}/pdf`}
            className="border border-card-border px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-steel hover:border-steel transition-colors"
          >
            Download PDF
          </a>
        }
      />

      <section className="border-y border-card-border py-3">
        <InvoiceLifecycleActions
          projectId={invoice.projectId}
          invoiceId={invoice.id}
          status={invoice.status}
        />
      </section>

      <section className="grid gap-6 sm:grid-cols-2">
        <div>
          <h2 className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Bill to
          </h2>
          <p className="mt-1 text-sm text-steel">{invoice.contact.name}</p>
          {invoice.contact.company &&
          invoice.contact.company !== invoice.contact.name ? (
            <p className="text-sm text-chrome">{invoice.contact.company}</p>
          ) : null}
          {invoice.contact.email ? (
            <p className="text-sm text-chrome">{invoice.contact.email}</p>
          ) : null}
        </div>
        {timeline.length > 0 ? (
          <div>
            <h2 className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
              Timeline
            </h2>
            <dl className="mt-1 space-y-0.5 text-sm">
              {timeline.map((row) => (
                <div key={row.label} className="flex gap-2">
                  <dt className="text-muted">{row.label}</dt>
                  <dd className="text-chrome">
                    {row.value!.toLocaleDateString("en-US", dateFormat)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
          Line items
        </h2>
        <div className="border border-card-border overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card-border">
                <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Description
                </th>
                <th className="px-4 py-3 text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Qty
                </th>
                <th className="px-4 py-3 text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Rate
                </th>
                <th className="px-4 py-3 text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {/*
                An invoice with no lines used to render four column headers over
                an empty body: the last screen on the get-paid path, saying
                nothing. Both creation routes enforce at least one line, so this
                branch is a floor rather than a common state, and it says what is
                missing and where a real invoice comes from instead of showing a
                header row with a void under it.
              */}
              {invoice.lineItems.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-5">
                    <EmptyState
                      title="No line items on this invoice."
                      detail="Scheduled invoices are generated with their lines already on them, each drawn from the accepted project value. There is nothing on this record to bill, so create the correct milestone invoice from the project's Invoicing tab."
                      action={{
                        label: "Project invoicing",
                        href: `/app/production/projects/${invoice.project.id}/invoicing`,
                      }}
                    />
                  </td>
                </tr>
              ) : null}
              {invoice.lineItems.map((item) => (
                <tr key={item.id} className="border-b border-card-border">
                  <td className="px-4 py-3 text-steel">{item.description}{item.taxable ? <span className="ml-2 text-[9px] uppercase tracking-widest text-muted">Taxable</span> : null}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-chrome">
                    {String(Number(item.quantity))}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-chrome">
                    {formatInvoiceCents(item.unitAmountCents, invoice.currency)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-steel">
                    {formatInvoiceCents(item.amountCents, invoice.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto max-w-xs space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Subtotal</dt>
            <dd className="tabular-nums text-chrome">
              {formatInvoiceCents(invoice.subtotalCents, invoice.currency)}
            </dd>
          </div>
          {invoice.taxCents !== 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted">Tax</dt>
              <dd className="tabular-nums text-chrome">
                {formatInvoiceCents(invoice.taxCents, invoice.currency)}
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-card-border pt-1">
            <dt className="text-steel">Invoice total</dt>
            <dd className="tabular-nums text-steel">
              {formatInvoiceCents(invoice.totalCents, invoice.currency)}
            </dd>
          </div>
          {payment.receivedCents > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted">Received</dt>
              <dd className="tabular-nums text-green-400">
                -{formatInvoiceCents(payment.receivedCents, invoice.currency)}
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-card-border pt-1">
            <dt className="text-steel">Balance due</dt>
            <dd className="tabular-nums text-steel">
              {formatInvoiceCents(payment.balanceCents, invoice.currency)}
            </dd>
          </div>
        </dl>
      </section>

      {/* The same three refusals canMintPayLink() applies, so the control is
          only offered where the POST behind it would succeed: a draft cannot
          receive a payment at all, and a settled invoice has nothing to
          collect. */}
      {canMintPayLink({
        status: invoice.status,
        totalCents: invoice.totalCents,
        paidCents: payment.receivedCents,
      }).ok ? (
        <section className="border-t border-card-border pt-4">
          <InvoicePayLink
            projectId={invoice.projectId}
            invoiceId={invoice.id}
            initial={{
              url:
                invoice.payToken && payLinkBase !== null
                  ? payLinkUrl(payLinkBase, invoice.payToken)
                  : null,
              expiresAt: invoice.payTokenExpiresAt?.toISOString() ?? null,
              revoked: invoice.payTokenRevokedAt !== null,
            }}
            canCollect={data.depositAccount.status.ready}
            accountSummary={data.depositAccount.status.summary}
          />
        </section>
      ) : null}

      {/* A draft has nothing to bill yet and a voided invoice must not reach
          the books, so QuickBooks is offered once the invoice is issued. */}
      {invoice.status !== "draft" && invoice.status !== "void" ? (
        <InvoiceQuickBooks
          invoiceId={invoice.id}
          qbInvoiceId={invoice.qbInvoiceId}
          qbInvoiceLink={invoice.qbInvoiceLink}
          qbInvoiceSyncStatus={invoice.qbInvoiceSyncStatus}
        />
      ) : null}

      {data.bankDeposit &&
      invoice.status !== "draft" &&
      invoice.status !== "void" &&
      (payment.balanceCents > 0 || data.bankDeposit.recordedPaymentId) ? (
        <BankDepositSuggestion
          projectId={invoice.projectId}
          invoiceId={invoice.id}
          suggestion={data.bankDeposit}
        />
      ) : null}

      {invoice.status !== "draft" && invoice.status !== "void" ? (
        <InvoicePaymentForm
          projectId={invoice.projectId}
          invoiceId={invoice.id}
          balanceCents={payment.balanceCents}
          currency={invoice.currency}
        />
      ) : null}

      <InvoicePaymentLedger
        projectId={invoice.projectId}
        invoiceId={invoice.id}
        payments={invoice.payments.map((row) => ({
          id: row.id,
          kind: row.kind,
          amountCents: row.amountCents,
          receivedAtIso: row.receivedAt.toISOString(),
          method: row.method,
          reference: row.reference,
          note: row.note,
          reversalOfPaymentId: row.reversalOfPaymentId,
        }))}
        currency={invoice.currency}
        timeZone={data.timeZone}
      />

      <Link
        href={`/app/production/projects/${invoice.projectId}/invoicing`}
        className="inline-block text-[10px] uppercase tracking-widest text-muted hover:text-steel"
      >
        Back to invoices
      </Link>
    </AdminPaperPage>
  );
}
