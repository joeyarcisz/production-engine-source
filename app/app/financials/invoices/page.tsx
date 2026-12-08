import Link from "next/link";
import ConnectPrompt from "@/components/integrations/ConnectPrompt";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { FinanceCardPage } from "@/components/admin/finance/FinanceCardLayout";
import InvoicesTable, {
  type InvoiceRow,
} from "@/components/admin/finance/InvoicesTable";
import { formatInvoiceCents } from "@/lib/invoice-display";
import {
  deriveClientInvoiceDisplayStatus,
  deriveOpenInvoiceStatus,
  summarizeInvoicePayments,
} from "@/lib/client-invoice-payment";
import {
  EXAMPLE_ROW_LABEL,
  EXCLUDE_EXAMPLE_PROJECT_WHERE,
  isSyntheticMoneyProject,
  sumRealProjectCents,
} from "@/lib/example-project";

export const metadata = { title: "Client invoices · Production Engine" };

/**
 * How many invoice rows the table renders. A table is read, not audited, and
 * the newest hundred is what a producer scans. The number of rows on screen has
 * nothing to do with what the tiles above them claim. See the second query.
 */
const TABLE_WINDOW = 100;

export default async function InvoicesHomePage() {
  const data = await runPageInTenantScope(async () => {
    const [
      rawInvoices,
      openDrifts,
      tileInvoices,
      totalCount,
      liveCount,
      draftCount,
      config,
    ] = await Promise.all([
      prisma.clientInvoice.findMany({
        include: {
          project: { select: { name: true, isExample: true } },
          payments: true,
        },
        orderBy: { createdAt: "desc" },
        take: TABLE_WINDOW,
      }),
      prisma.qbReconcileAlert.findMany({
        where: { resolvedAt: null, clientInvoiceId: { not: null } },
        orderBy: { detectedAt: "desc" },
        select: {
          clientInvoiceId: true,
          driftKind: true,
          qbValue: true,
        },
      }),
      // Every issued invoice the workspace owns, and deliberately not the
      // window above. The tiles used to be summed from the same 200-row read
      // that fed the table, so Outstanding, Overdue and Collected were a
      // claim about the most recent 200 invoices while the page presented
      // them as a claim about the business. Past that many, money simply
      // went missing from the tiles and nothing on screen said so.
      //
      // Same query lib/backlog-ar.ts already runs for the AR report: the
      // example fixture is dropped in the `where` and re-checked row-side
      // below, and the payment rows come along because a balance is not a
      // column.
      prisma.clientInvoice.findMany({
        where: {
          status: { notIn: ["draft", "void"] },
          project: EXCLUDE_EXAMPLE_PROJECT_WHERE,
        },
        select: {
          id: true,
          totalCents: true,
          dueAt: true,
          project: { select: { id: true, isExample: true } },
          payments: {
            select: {
              id: true,
              kind: true,
              amountCents: true,
              receivedAt: true,
              reversalOfPaymentId: true,
            },
          },
        },
      }),
      // Counted, not measured off the window. "200 invoices" was the read
      // size, not the answer, and it would have stayed 200 forever.
      prisma.clientInvoice.count(),
      prisma.clientInvoice.count({
        where: { project: EXCLUDE_EXAMPLE_PROJECT_WHERE },
      }),
      prisma.clientInvoice.count({
        where: { status: "draft", project: EXCLUDE_EXAMPLE_PROJECT_WHERE },
      }),
      prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
    ]);
    return {
      rawInvoices,
      openDrifts,
      tileInvoices,
      totalCount,
      liveCount,
      draftCount,
      timeZone: config?.ianaTimezone || "UTC",
    };
  });
  if (!data) redirect("/sign-in");
  const now = new Date();
  const driftByInvoiceId = new Map<string, { qbTotalCents: number | null }>();
  for (const drift of data.openDrifts) {
    if (!drift.clientInvoiceId || driftByInvoiceId.has(drift.clientInvoiceId)) {
      continue;
    }
    const parsed = drift.driftKind === "total" ? Number(drift.qbValue) : NaN;
    driftByInvoiceId.set(drift.clientInvoiceId, {
      qbTotalCents: Number.isSafeInteger(parsed) ? parsed : null,
    });
  }
  const invoices: InvoiceRow[] = data.rawInvoices.map((invoice) => {
    const payment = summarizeInvoicePayments(
      invoice.totalCents,
      invoice.payments,
    );
    const status = deriveClientInvoiceDisplayStatus({
      status: invoice.status,
      receivedCents: payment.receivedCents,
      balanceCents: payment.balanceCents,
      dueAt: invoice.dueAt,
      now,
      timeZone: data.timeZone,
    });
    return {
      id: invoice.id,
      number: invoice.number,
      projectId: invoice.projectId,
      projectName: invoice.project.name,
      projectIsExample: invoice.project.isExample,
      status,
      totalCents: invoice.totalCents,
      receivedCents: payment.receivedCents,
      balanceCents: payment.balanceCents,
      currency: invoice.currency,
      dueAt: invoice.dueAt,
      qbDrift: driftByInvoiceId.get(invoice.id) ?? null,
    };
  });
  // Every tenant ships with the seeded walkthrough project and its paid
  // $81,000 DEMO-INV-001. The table below keeps that row, tagged, because the
  // walkthrough is the point; these tiles are a claim about this producer's
  // business and count sold work only (lib/example-project.ts).
  //
  // The `where` above already dropped the fixture. Summing through
  // sumRealProjectCents anyway is the same belt-and-braces lib/backlog-ar.ts
  // uses: the column is the rule, the id prefix is the backstop, and a row that
  // reached here through a relation the filter did not cover still cannot land
  // in a total.
  const issued = data.tileInvoices.map((invoice) => {
    const payment = summarizeInvoicePayments(
      invoice.totalCents,
      invoice.payments,
    );
    return {
      project: invoice.project,
      dueAt: invoice.dueAt,
      receivedCents: payment.receivedCents,
      balanceCents: payment.balanceCents,
    };
  });
  const exampleCount = data.totalCount - data.liveCount;
  const liveCount = data.liveCount;
  const outstandingCents = sumRealProjectCents(
    issued,
    (invoice) => invoice.project,
    (invoice) => invoice.balanceCents,
  );
  const overdue = issued.filter(
    (invoice) =>
      invoice.balanceCents > 0 &&
      invoice.dueAt !== null &&
      deriveOpenInvoiceStatus({
        dueAt: invoice.dueAt,
        now,
        timeZone: data.timeZone,
      }) === "overdue" &&
      !isSyntheticMoneyProject(invoice.project),
  );
  const overdueCents = overdue.reduce(
    (sum, invoice) => sum + invoice.balanceCents,
    0,
  );
  const paidCents = sumRealProjectCents(
    issued,
    (invoice) => invoice.project,
    (invoice) => invoice.receivedCents,
  );
  const showSignals = outstandingCents > 0 || paidCents > 0;
  const tiles = [
    {
      label: "Outstanding",
      value: formatInvoiceCents(outstandingCents),
      detail: "Open invoice balances",
      toneClass: "text-steel",
    },
    ...(overdue.length > 0
      ? [
          {
            label: "Overdue",
            value: formatInvoiceCents(overdueCents),
            detail:
              overdue.length === 1
                ? "1 invoice past due"
                : `${overdue.length} invoices past due`,
            toneClass: "text-red-400",
          },
        ]
      : []),
    {
      label: "Collected",
      value: formatInvoiceCents(paidCents),
      detail: "Active payment receipts",
      toneClass: "text-green-400",
    },
  ];
  const draftCount = data.draftCount;
  // What the table is showing, when that is not everything. A silent cap on a
  // money page reads as "this is all of it".
  const windowed = data.totalCount > invoices.length;

  return (
    <FinanceCardPage
      active="invoices"
      title="Invoices"
      summary="Every client invoice in one place. Create one at any point in a project and send it when you are ready."
      headerAction={
        <Link
          href="/app/documents/new?template=client-invoice"
          className="inline-flex items-center justify-center bg-steel px-4 py-2 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
        >
          New invoice
        </Link>
      }
    >
      <ConnectPrompt provider="quickbooks" />
      {showSignals ? (
        <section className="border-y border-card-border py-3">
          <dl
            className={`grid grid-cols-2 gap-4 ${tiles.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
          >
            {tiles.map((tile) => (
              <div key={tile.label}>
                <dt className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                  {tile.label}
                </dt>
                <dd
                  className={`mt-1 font-[family-name:var(--font-heading)] text-xl tabular-nums ${tile.toneClass}`}
                >
                  {tile.value}
                </dd>
                <dd className="mt-0.5 text-xs text-muted">{tile.detail}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
            All invoices
          </h2>
          <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            {data.totalCount === 0
              ? "0 invoices"
              : `${liveCount} ${liveCount === 1 ? "invoice" : "invoices"}${draftCount > 0 ? ` · ${draftCount} draft` : ""}${exampleCount > 0 ? ` · ${exampleCount} ${EXAMPLE_ROW_LABEL.toLowerCase()}` : ""}`}
          </span>
        </div>
        <InvoicesTable rows={invoices} showProject timeZone={data.timeZone} />
        {windowed ? (
          <p className="text-xs text-muted">
            Showing the {invoices.length} most recent. The totals above read
            every invoice; open a project to see the rest of its own.
          </p>
        ) : null}
      </section>
    </FinanceCardPage>
  );
}
