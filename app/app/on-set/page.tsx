import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { formatUSD } from "@/lib/money-format";
import { getWaitingOnYouInvoices, ON_SET_PROJECT_STATUSES, pickOnSetProject } from "@/lib/on-set";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import VendorPaymentStatusChip from "@/components/admin/VendorPaymentStatusChip";
import PaymentAdvance from "@/components/vendors/PaymentAdvance";
import OnSetReceiptCard from "@/components/production/OnSetReceiptCard";
import OnSetProjectPicker from "@/components/production/OnSetProjectPicker";
import OnSetMissingReceipts from "@/components/production/OnSetMissingReceipts";
import { listMissingReceipts } from "@/lib/plaid-finance-db";
import { budgetLineForBankCategory } from "@/lib/plaid-finance";
import OnSetTodaysMoney from "@/components/production/OnSetTodaysMoney";
import { loadTodaysMoney } from "@/lib/todays-money";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { logError } from "@/lib/logger";
import OnSetOwedToCrew from "@/components/production/OnSetOwedToCrew";
import { listOwedToCrew } from "@/lib/crew-owed";

export const metadata = { title: "On set · Production Engine" };

export const dynamic = "force-dynamic";

/**
 * A phone-first shortcut for a producer standing on a shoot day: snap a
 * receipt against the project you're on, and see the vendor invoices waiting
 * on a decision, without opening the Money desk on a 375px screen.
 *
 * TWO SECTIONS, ONE PAGE. The receipt half is native `production`: it calls
 * the same two routes the project's own Money tab already calls
 * (POST .../receipts/extract and POST .../reimbursables), both classified
 * `production` in lib/section-permissions.ts. The vendor-invoice half is
 * `financials` data. Rather than fetch it through a client call this page's
 * own `production` section cannot reach, it is read here, server-side, with
 * Prisma inside the tenant scope (which the page-fetch build gate does not
 * see at all, by its own documented rule), and the section itself only
 * decides whether to RENDER it: `canAccessSection(..., "financials")` below.
 * A member holding only `production` gets the receipt card and no invoice
 * list; a member holding both gets both. The one write the list makes,
 * advancing a payment through PaymentAdvance, is `financials` by route but a
 * `production` member holding the receipt-only view can never see the button
 * to make it; a member who CAN see it already holds `financials` and the
 * route's own guard would allow it regardless. The SHARED_PATHS entry beside
 * `/api/vendor-invoices/*\/payment-status` exists so the page's own
 * `production` classification does not 403 the click for a member who holds
 * both sections, the same shape as funding and actualization writes already
 * take from inside a project.
 */

const WAITING_LIST_CAP = 20;

async function OnSetContent({ projectId }: { projectId?: string }) {
  const context = requireTenant();
  // context.sections is already `grantedSections()`'s output (role bypass
  // applied at the auth seam, see lib/page-tenant.ts), so this is the same
  // answer decidePathAccess/canAccessSection would give for `financials`.
  const holdsFinancials = context.sections?.includes("financials") ?? false;

  const [projects] = await Promise.all([
    prisma.project.findMany({
      where: { deletedAt: null, status: { in: ON_SET_PROJECT_STATUSES } },
      select: { id: true, name: true, status: true, startDate: true, endDate: true },
      orderBy: { updatedAt: "desc" },
      take: 50,
    }),
  ]);

  if (projects.length === 0) {
    return (
      <EmptyState
        title="No open job to log a receipt against."
        detail="On set works against an open job, from prep through wrap. Start or reopen one from Projects, then come back here to snap a receipt."
        action={{ label: "Projects", href: "/app/production/projects" }}
      />
    );
  }

  const selectedProjectId = pickOnSetProject(projects, projectId)!.id;

  const budget = await prisma.projectBudget.findFirst({
    where: { projectId: selectedProjectId },
    select: {
      lineItems: {
        select: { id: true, category: true, description: true },
        orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
      },
    },
  });
  const budgetLines = budget?.lineItems ?? [];

  const waiting = holdsFinancials
    ? await getWaitingOnYouInvoices(prisma, context.tenantId, WAITING_LIST_CAP)
    : { count: 0, invoices: [] };
  const waitingCount = waiting.count;

  // Card charges on this job with no receipt: bank data, so `financials`
  // only, and only once a bank is connected (otherwise "every charge has its
  // receipt" would be a claim about charges nobody can see).
  const bankConnected = holdsFinancials && (await prisma.plaidItem.count()) > 0;
  const missing = bankConnected ? await listMissingReceipts(selectedProjectId) : null;
  const missingCharges = (missing?.rows ?? []).map((row) => ({
    transactionId: row.transactionId,
    amountCents: row.amountCents,
    description: row.description,
    date: row.date,
    why: row.why,
    suggestedBudgetLineItemId:
      row.budgetLineItemId ?? budgetLineForBankCategory(row.bankCategory, budgetLines)?.id ?? null,
  }));
  const waitingInvoices = waiting.invoices;

  // Spend and pace are `financials` data, like the bank rows above. A
  // failure here costs the card, never the receipt form.
  let todaysMoney: Awaited<ReturnType<typeof loadTodaysMoney>> = null;
  if (holdsFinancials) {
    try {
      todaysMoney = await loadTodaysMoney(selectedProjectId, await getTenantTimeZone());
    } catch (error) {
      logError({ route: "/app/on-set (today's money)" }, error);
    }
  }

  // "Who paid?" on a receipt, and what the job owes crew who paid out of
  // pocket. Receipt data, like the camera above, so no financials gate.
  const [crew, owed] = await Promise.all([
    prisma.projectCrew.findMany({
      // A crew row with no booking status is still on the job; SQL's NOT alone would drop it.
      where: { projectId: selectedProjectId, OR: [{ bookingStatus: null }, { bookingStatus: { not: "cancelled" } }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    }),
    listOwedToCrew(selectedProjectId),
  ]);

  const now = new Date();
  const msPerDay = 24 * 60 * 60 * 1000;

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-md border border-card-border bg-card p-4">
        <OnSetProjectPicker projectId={selectedProjectId} projects={projects.map((p) => ({ id: p.id, name: p.name }))} />
        <OnSetReceiptCard projectId={selectedProjectId} budgetLines={budgetLines} crew={crew} />
      </section>

      <OnSetOwedToCrew projectId={selectedProjectId} owed={owed} />

      {todaysMoney ? <OnSetTodaysMoney money={todaysMoney} projectId={selectedProjectId} /> : null}

      {missing ? (
        <OnSetMissingReceipts
          projectId={selectedProjectId}
          charges={missingCharges}
          totalCents={missing.totalCents}
          budgetLines={budgetLines}
        />
      ) : null}

      {holdsFinancials && (
        <section className="space-y-3">
          <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
            Waiting on you
          </h2>
          {waitingInvoices.length === 0 ? (
            <EmptyState
              title="Nothing waiting on a payment decision."
              detail="Vendor invoices that are not yet paid or voided show up here, across every open job, soonest due first."
              action={{ label: "Vendor invoices", href: "/app/vendors/invoices" }}
            />
          ) : (
            <ul className="space-y-2">
              {waitingInvoices.map((invoice) => {
                const daysUntilDue = invoice.dueDate
                  ? Math.ceil((invoice.dueDate.getTime() - now.getTime()) / msPerDay)
                  : null;
                const overdue = daysUntilDue !== null && daysUntilDue < 0;
                return (
                  <li
                    key={invoice.id}
                    className={`rounded-md border p-3 ${
                      overdue ? "border-red-500/25 bg-red-500/[0.035]" : "border-card-border bg-card"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-steel">{invoice.vendorName}</p>
                        <p className="truncate text-xs text-muted">{invoice.projectName}</p>
                      </div>
                      <VendorPaymentStatusChip state={invoice.state} />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <p className="font-[family-name:var(--font-heading)] text-lg tabular-nums text-steel">
                        {formatUSD(invoice.amountCents / 100)}
                      </p>
                      <p
                        className={`text-[10px] uppercase tracking-widest ${
                          overdue ? "text-red-300" : "text-muted"
                        }`}
                      >
                        {invoice.dueDate
                          ? overdue
                            ? `${Math.abs(daysUntilDue ?? 0)}d late`
                            : daysUntilDue === 0
                              ? "Due today"
                              : `Due in ${daysUntilDue}d`
                          : "No due date"}
                      </p>
                    </div>
                    <div className="mt-3">
                      <PaymentAdvance invoiceId={invoice.id} state={invoice.state} size="touch" />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {waitingCount > waitingInvoices.length && (
            <p className="text-xs text-muted">
              {waitingCount - waitingInvoices.length} more waiting, not shown here.{" "}
              <Link href="/app/vendors/invoices" className="underline hover:text-steel">
                See all vendor invoices
              </Link>
              .
            </p>
          )}
        </section>
      )}
    </div>
  );
}

export default async function OnSetPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const { project } = await searchParams;
  const rendered = await runPageInTenantScope(() => OnSetContent({ projectId: project }));
  if (rendered === null) redirect("/sign-in");
  return (
    <AdminPaperPage width="narrow">
      <header>
        <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
          On set
        </h1>
        <p className="mt-1 text-xs text-muted">
          Snap a receipt against the job you&apos;re on, and act on the vendor
          invoices waiting for a decision.
        </p>
      </header>
      {rendered}
    </AdminPaperPage>
  );
}
