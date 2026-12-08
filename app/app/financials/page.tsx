import { Suspense } from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { resolvePageTenantContext } from "@/lib/page-tenant";
import { getTenant, withTenant, type TenantContext } from "@/lib/tenant-context";
import { FinanceRecordTablesSkeleton } from "@/components/admin/StreamingSkeletons";
import { getLatestQboSnapshots } from "@/lib/qbo-snapshots";
import type {
  AgingComputed,
  CashPositionComputed,
  PnlComputed,
} from "@/lib/quickbooks-read";
import { crewInvoiceDisplayStatus } from "@/lib/crew-invoice-status";
import { withExampleTag } from "@/lib/example-project";
import {
  FinanceCardPage,
  FinanceCardRecordTable,
  FinanceCardSignalStrip,
  QuietLink,
  formatCents,
  type FinanceRecordRow,
  type FinanceSignal,
} from "@/components/admin/finance/FinanceCardLayout";
import { QboSyncNowButton } from "@/components/admin/finance/QboSyncNowButton";
import RecordMoneyButton from "@/components/admin/finance/RecordMoneyButton";
import { MONEY_ROUTES, type MoneyRouteKey } from "@/lib/money-routes";
import { decidePathAccess } from "@/lib/section-permissions";
import { loadBankCashPosition } from "@/lib/plaid-finance-db";
import BankCashOutlook from "@/components/admin/finance/BankCashOutlook";

export const metadata = { title: "Money · Production Engine" };

function formatDate(value: Date | null | undefined): string {
  if (!value) return "No date set";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: getTenant()?.timezone ?? "UTC",
  }).format(value);
}

function readableStatus(value: string | null | undefined): string {
  if (!value) return "Open";
  return value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function isPastDue(value: Date | null | undefined): boolean {
  if (!value) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return value < today;
}

function ledgerTone(stage: string, dueAt?: Date | null, paidAt?: Date | null): FinanceRecordRow["tone"] {
  if (stage === "paid" || paidAt) return "good";
  if (isPastDue(dueAt)) return "danger";
  if (stage === "expected" || stage === "invoiced" || stage === "committed") return "watch";
  return "neutral";
}

/** Relative "synced N ago" label. Timezone-agnostic by design (elapsed time). */
function syncedAgo(fetchedAtIso: string): string {
  const ms = Date.now() - new Date(fetchedAtIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * Everything below the page's in-page <Suspense>: the QuickBooks figures and
 * the four record tables, which together are the whole cost of this page.
 *
 * This renders in a LATER React pass than the page shell, after the shell's
 * tenant scope has already unwound (the Node 22 AsyncLocalStorage trap, same
 * shape as components/admin/traffic/TrafficCockpitSummary.tsx), so the caller
 * re-enters scope around it explicitly.
 */
async function FinancialsBody() {
  // Deliberately NOT filtered for example projects. Every section below is a
  // ROW LIST, not a total: FinanceCardRecordTable sums nothing, and the only
  // figures on this page are the QuickBooks signals, which come from the
  // producer's accounting file and never touch a seeded project.
  //
  // So the honest fix here is a tag, not a filter. Dropping the seeded
  // walkthrough's rows would leave a brand-new tenant's Money page empty and
  // would hide the walkthrough's own money step. Fixture rows stay visible and
  // carry "Example" in their meta line; the surfaces that DO total money (the
  // invoices tiles, procurement's attention counts, computeAP,
  // computeBacklogAndAR) exclude them. See SYNTHETIC_MONEY_RULE in
  // lib/example-project.ts.
  const activeProjectWhere: Prisma.ProjectWhereInput = {
    status: { notIn: ["ARCHIVED", "archived"] },
  };

  // ---- Real company money: QuickBooks (the only trusted live source) ----
  // QBO snapshots are tenant-scoped; the active organization sees only its
  // own connection and cached accounting figures.
  const [qboConnection, qboSnaps, bankPosition] = await Promise.all([
    prisma.quickBooksConnection.findFirst({
      select: { connected: true, companyName: true, realmId: true },
    }),
    getLatestQboSnapshots(["cash_position", "ar_aging", "ap_aging", "pnl"]),
    // The connected bank's own balances (Plaid, read-only) and the outlook
    // built on them. Renders nothing when no bank is connected.
    loadBankCashPosition(),
  ]);

  const cash = qboSnaps.cash_position?.computed as CashPositionComputed | undefined;
  const ar = qboSnaps.ar_aging?.computed as AgingComputed | undefined;
  const ap = qboSnaps.ap_aging?.computed as AgingComputed | undefined;
  const pnl = qboSnaps.pnl?.computed as PnlComputed | undefined;

  const presentSnaps = [
    qboSnaps.cash_position,
    qboSnaps.ar_aging,
    qboSnaps.ap_aging,
    qboSnaps.pnl,
  ].filter((s): s is NonNullable<typeof s> => Boolean(s));
  const latestFetchedAt =
    presentSnaps.length > 0
      ? presentSnaps.map((s) => s.fetchedAt).sort().slice(-1)[0]
      : null;
  const anyStale = presentSnaps.some((s) => s.isStale);

  const moneySignals: FinanceSignal[] = [];
  if (cash) {
    moneySignals.push({
      label: "Cash on hand",
      value: formatCents(cash.cashOnHandCents),
      detail:
        cash.bankAccountCount === 1
          ? "1 bank account"
          : `${cash.bankAccountCount} bank accounts`,
      tone: cash.cashOnHandCents > 0 ? "good" : "neutral",
    });
  }
  if (ar) {
    moneySignals.push({
      label: "Owed to you",
      value: formatCents(ar.totalCents),
      detail:
        ar.bucket61PlusCents > 0
          ? `${formatCents(ar.bucket61PlusCents)} over 60 days late`
          : "Open invoices",
      tone: ar.bucket61PlusCents > 0 ? "watch" : ar.totalCents > 0 ? "good" : "neutral",
    });
  }
  if (pnl) {
    // A snapshot computed before the P&L parser fix may carry 0 for total
    // income / total expenses while net income is correct. Show "Updating" in
    // that window rather than a misleading $0; the next sync repopulates it.
    const revenueResolved = pnl.totalIncomeCents > 0 || pnl.netIncomeCents === 0;
    const expensesResolved = pnl.totalExpensesCents > 0 || pnl.netIncomeCents === 0;
    moneySignals.push({
      label: "Revenue (YTD)",
      value: revenueResolved ? formatCents(pnl.totalIncomeCents) : "Updating",
      detail: "Year to date",
      tone: "good",
    });
    moneySignals.push({
      label: "Expenses (YTD)",
      value: expensesResolved ? formatCents(pnl.totalExpensesCents) : "Updating",
      detail: "Year to date",
      tone: "neutral",
    });
    // QuickBooks' own net income does not always equal income minus expenses:
    // other income, other expense, and taxes land in net without appearing in
    // either total. Say so in the standfirst rather than printing a figure the
    // producer cannot reconcile against the two tiles above it. Integer cents
    // throughout; formatCents is the only division by 100.
    const reconcilingCents =
      pnl.netIncomeCents - (pnl.totalIncomeCents - pnl.totalExpensesCents);
    const netDetail =
      !revenueResolved || !expensesResolved
        ? "QuickBooks net income"
        : reconcilingCents === 0
          ? "Income minus expenses"
          : reconcilingCents > 0
            ? `Income minus expenses, plus ${formatCents(reconcilingCents)} QuickBooks nets in`
            : `Income minus expenses, less ${formatCents(Math.abs(reconcilingCents))} QuickBooks nets out`;
    moneySignals.push({
      label: "Net profit (YTD)",
      value: formatCents(pnl.netIncomeCents),
      detail: netDetail,
      tone: pnl.netIncomeCents < 0 ? "danger" : "good",
    });
  }
  if (ap) {
    moneySignals.push({
      label: "You owe",
      value: formatCents(ap.totalCents),
      detail: ap.totalCents === 0 ? "No open bills" : "Open bills",
      tone: ap.totalCents > 0 ? "watch" : "good",
    });
  }

  const moneyConnected = Boolean(true && qboConnection?.connected);
  const moneyDetail = (() => {
    const name = qboConnection?.companyName ?? "QuickBooks";
    if (!latestFetchedAt) return `${name} connected. No data synced yet.`;
    const stale = anyStale ? ". Refreshing" : "";
    return `${name}. Synced ${syncedAgo(latestFetchedAt)}${stale}.`;
  })();

  // ---- Tenant-scoped operational records (real data, hidden when empty) ----
  const [
    purchaseOrders,
    vendorCommitments,
    payrollCloseouts,
    crewInvoices,
    commitmentLedgerEntries,
    revenueLedgerEntries,
    vendors,
  ] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { project: activeProjectWhere },
      orderBy: { issuedAt: "desc" },
      take: 8,
      select: {
        id: true,
        number: true,
        status: true,
        amountCents: true,
        issuedAt: true,
        project: { select: { id: true, name: true } },
        commitment: { select: { description: true, vendor: { select: { name: true } } } },
        invoices: { select: { amountCents: true, paymentStatuses: { orderBy: { updatedAt: "desc" }, take: 1, select: { state: true } } } },
      },
    }),
    prisma.vendorCommitment.findMany({
      where: { project: activeProjectWhere },
      orderBy: { updatedAt: "desc" },
      take: 8,
      select: {
        id: true,
        status: true,
        description: true,
        rateCents: true,
        startDate: true,
        project: { select: { id: true, name: true } },
        vendor: { select: { name: true, category: true } },
        purchaseOrders: { select: { amountCents: true, status: true } },
      },
    }),
    prisma.payrollCloseout.findMany({
      where: { project: activeProjectWhere },
      orderBy: { updatedAt: "desc" },
      take: 8,
      select: {
        id: true,
        state: true,
        payrollVendorName: true,
        totalPaidCents: true,
        payrollIssuedAt: true,
        closedAt: true,
        project: { select: { id: true, name: true } },
      },
    }),
    prisma.crewInvoice.findMany({
      where: {
        // Cancellation lives on the Document (the CrewInvoiceStatus enum has no
        // CANCELLED value), so exclude cancelled-doc invoices here or they show
        // as live payroll. Merge with the project-scope filter.
        document: {
          status: { not: "CANCELLED" },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 8,
      select: {
        id: true,
        status: true,
        paidAt: true,
        updatedAt: true,
        crewMember: { select: { name: true, role: true } },
        document: { select: { project: { select: { id: true, name: true } } } },
        commitmentLedgerEntries: { select: { amountCents: true, lifecycleStage: true, dueDate: true, paidAt: true } },
      },
    }),
    prisma.commitmentLedgerEntry.findMany({
      where: { voidedAt: null, project: activeProjectWhere },
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
      take: 8,
      select: {
        id: true,
        label: true,
        amountCents: true,
        lifecycleStage: true,
        dueDate: true,
        paidAt: true,
        project: { select: { id: true, name: true } },
      },
    }),
    prisma.revenueLedgerEntry.findMany({
      where: { voidedAt: null, project: activeProjectWhere },
      orderBy: [{ expectedAt: "asc" }, { createdAt: "desc" }],
      take: 8,
      select: {
        id: true,
        label: true,
        amountCents: true,
        lifecycleStage: true,
        expectedAt: true,
        paidAt: true,
        project: { select: { id: true, name: true } },
        clientInvoice: { select: { number: true, status: true } },
      },
    }),
    prisma.vendor.findMany({
      where: {
        OR: [
          { commitments: { some: { project: activeProjectWhere } } },
          { invoices: { some: { purchaseOrder: { project: activeProjectWhere } } } },
        ],
      },
      orderBy: [{ preferred: "desc" }, { updatedAt: "desc" }],
      take: 8,
      select: { id: true, name: true, category: true, preferred: true, _count: { select: { commitments: true, invoices: true } } },
    }),
  ]);

  const crewRows: FinanceRecordRow[] = crewInvoices.map((invoice) => {
    const amount = invoice.commitmentLedgerEntries.reduce((sum, entry) => sum + entry.amountCents, 0);
    const ledgerPaid = invoice.commitmentLedgerEntries.some(
      (entry) => entry.lifecycleStage === "paid" && entry.paidAt != null,
    );
    const display = crewInvoiceDisplayStatus({
      status: invoice.status,
      paidAt: invoice.paidAt,
      ledgerPaid,
    });
    return {
      title: invoice.crewMember.name,
      detail: `${invoice.crewMember.role} / ${invoice.document.project?.name ?? "No project linked"} / updated ${formatDate(invoice.updatedAt)}`,
      status: display.label,
      amount: amount > 0 ? formatCents(amount) : undefined,
      tone: display.tone,
      href: "/app/crew-invoices",
      meta: withExampleTag("Crew invoice", invoice.document.project),
    };
  });

  const payrollRows: FinanceRecordRow[] = [
    ...payrollCloseouts.map((closeout) => ({
      title: closeout.project.name,
      detail: `${closeout.payrollVendorName ?? "Payroll vendor not set"} / issued ${formatDate(closeout.payrollIssuedAt)} / closed ${formatDate(closeout.closedAt)}`,
      status: readableStatus(closeout.state),
      amount: closeout.totalPaidCents != null ? formatCents(closeout.totalPaidCents) : undefined,
      tone: closeout.state === "closed" ? ("good" as const) : ("watch" as const),
      href: `/app/production/projects/${closeout.project.id}/wrap/closeouts`,
      meta: withExampleTag("Closeout", closeout.project),
    })),
    ...crewRows,
  ].slice(0, 12);

  const vendorRows: FinanceRecordRow[] = [
    ...purchaseOrders.map((po) => {
      const invoiced = po.invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0);
      return {
        title: `PO ${po.number} / ${po.commitment.vendor.name}`,
        detail: `${po.project.name} / ${po.commitment.description} / issued ${formatDate(po.issuedAt)} / ${formatCents(Math.max(po.amountCents - invoiced, 0))} remaining`,
        status: readableStatus(po.status),
        amount: formatCents(po.amountCents),
        tone: po.invoices.some((invoice) => invoice.paymentStatuses[0]?.state !== "paid") ? ("watch" as const) : ("neutral" as const),
        href: `/app/production/projects/${po.project.id}?tab=budget&panel=build`,
        meta: withExampleTag("Purchase order", po.project),
      };
    }),
    ...vendorCommitments.map((commitment) => ({
      title: `${commitment.vendor.name} / ${commitment.description}`,
      detail: `${commitment.project.name} / ${commitment.vendor.category} / starts ${formatDate(commitment.startDate)}`,
      status: readableStatus(commitment.status),
      amount: commitment.rateCents != null ? formatCents(commitment.rateCents) : undefined,
      tone: commitment.status === "cancelled" ? ("neutral" as const) : ("watch" as const),
      href: `/app/production/projects/${commitment.project.id}?tab=budget&panel=build`,
      meta: withExampleTag("Commitment", commitment.project),
    })),
    ...vendors.map((vendor) => ({
      title: vendor.name,
      detail: `${vendor.category} / ${vendor._count.commitments} commitment${vendor._count.commitments === 1 ? "" : "s"} / ${vendor._count.invoices} invoice${vendor._count.invoices === 1 ? "" : "s"}`,
      status: vendor.preferred ? "Preferred" : "Available",
      tone: vendor.preferred ? ("good" as const) : ("neutral" as const),
      href: "/app/vendors",
      meta: "Vendor",
    })),
  ].slice(0, 14);

  const ledgerRows: FinanceRecordRow[] = [
    ...revenueLedgerEntries.map((entry) => ({
      title: entry.clientInvoice?.number ? `${entry.label} / ${entry.clientInvoice.number}` : entry.label,
      detail: `${entry.project.name} / expected ${formatDate(entry.expectedAt)}`,
      status: `In / ${readableStatus(entry.lifecycleStage)}`,
      amount: `+${formatCents(entry.amountCents)}`,
      tone: ledgerTone(entry.lifecycleStage, entry.expectedAt, entry.paidAt),
      href: `/app/production/projects/${entry.project.id}/finance`,
      meta: withExampleTag("Revenue", entry.project),
    })),
    ...commitmentLedgerEntries.map((entry) => ({
      title: entry.label,
      detail: `${entry.project.name} / due ${formatDate(entry.dueDate)}`,
      status: `Out / ${readableStatus(entry.lifecycleStage)}`,
      amount: `-${formatCents(entry.amountCents)}`,
      tone: ledgerTone(entry.lifecycleStage, entry.dueDate, entry.paidAt),
      href: `/app/production/projects/${entry.project.id}/finance`,
      meta: withExampleTag("Commitment", entry.project),
    })),
  ].slice(0, 14);

  // Honest data-source status. Only renders when something actually needs
  // attention (NO-DASHBOARD-THEATER Rule 1 / Rule 6).
  const setupRows: FinanceRecordRow[] = [];
  if (true) {
    if (!qboConnection?.connected) {
      setupRows.push({
        title: "QuickBooks is not connected",
        detail: "Connect QuickBooks to see live cash, revenue, expenses, and what you are owed.",
        status: "Needs setup",
        tone: "watch",
        /* The QuickBooks card on /app/settings is behind isPlatformOwner, an
           env allowlist of user ids that no customer is on, so a workspace
           following this row landed on a page with no QuickBooks control at
           all. Worse, the nav calls that page "Plan & Billing", so the one
           action that would fill this whole screen read as an upsell. The
           tenant-facing connect button is on /app/system/integrations, which
           the same producer already reaches from the Integrations nav row. */
        href: "/app/system/integrations",
        meta: "Data source",
      });
    } else if (moneySignals.length === 0) {
      setupRows.push({
        title: "QuickBooks connected, nothing synced yet",
        detail: "Run a sync to pull cash, profit, invoices, and bills.",
        status: "Awaiting sync",
        tone: "watch",
        meta: "Data source",
      });
    } else if (anyStale) {
      setupRows.push({
        title: "QuickBooks figures are past their refresh window",
        detail: "Use Sync now to pull the latest cash, profit, and invoices.",
        status: "Refresh",
        tone: "watch",
        meta: "Data source",
      });
    }
  }

  return (
    <>
      <BankCashOutlook position={bankPosition} showDetailLink />

      {moneyConnected && moneySignals.length > 0 ? (
        <FinanceCardSignalStrip
          title="Money right now"
          detail={moneyDetail}
          items={moneySignals}
        />
      ) : null}

      <FinanceCardRecordTable
        title="Crew pay"
        detail="Crew invoice payment status and payroll closeouts."
        rows={payrollRows}
        emptyLabel="Nothing to pay crew yet. Book crew on a project, and their invoices plus that project's payroll closeout land here."
        action={<QuietLink href="/app/financials/payroll">Open crew pay</QuietLink>}
      />

      <FinanceCardRecordTable
        title="Vendors and spending"
        detail="What you owe vendors and what is approved to spend."
        rows={vendorRows}
        emptyLabel="No vendor spending yet. Approve a vendor commitment on a project budget and the purchase order shows here alongside what has been billed against it."
        action={<QuietLink href="/app/financials/procurement">Open bills</QuietLink>}
      />

      <FinanceCardRecordTable
        title="Money in and out"
        detail="What is coming in and what is going out."
        rows={ledgerRows}
        emptyLabel="No money movement recorded yet. Client invoices and the commitments you owe appear here together, so you can see what is expected in against what is due out."
        action={<QuietLink href="/app/financials/cashflow">Open cash</QuietLink>}
      />

      <FinanceCardRecordTable
        title="Setup"
        detail="Data sources that still need attention."
        emptyLabel="Every data source is connected and current. A source that needs reconnecting, or figures that have gone stale, appear here."
        rows={setupRows}
        collapsed
      />
    </>
  );
}

/** Re-enters the page's tenant scope for the streamed pass. */
async function ScopedFinancialsBody({ ctx }: { ctx: TenantContext }) {
  return withTenant(ctx, FinancialsBody);
}

export default async function FinancialsPageScoped() {
  // Auth, tenant scope and database reachability are settled HERE, above the
  // boundary, while the HTTP status can still change: resolvePageTenantContext
  // performs a real tenant-scoped read, so a broken scope or an unreachable
  // database answers 500 rather than streaming a 200 with an empty page.
  // Only the QuickBooks figures and the record tables stream below it.
  const ctx = await resolvePageTenantContext();
  if (!ctx) redirect("/sign-in");

  // Offer only the doors this member can walk through: each row is decided by
  // the same check that guards the page it points to.
  const moneyRoutes = (Object.keys(MONEY_ROUTES) as MoneyRouteKey[]).filter(
    (key) =>
      decidePathAccess(MONEY_ROUTES[key].href.split("?")[0], {
        role: ctx.role,
        sections: ctx.sections,
      }).allow,
  );

  return (
    <FinanceCardPage
      active="overview"
      title="Money"
      summary="What your team needs to know about money today. Live figures come from QuickBooks."
      headerAction={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <QboSyncNowButton />
          <RecordMoneyButton routes={moneyRoutes} />
        </div>
      }
    >
      <Suspense fallback={<FinanceRecordTablesSkeleton />}>
        <ScopedFinancialsBody ctx={ctx} />
      </Suspense>
    </FinanceCardPage>
  );
}
