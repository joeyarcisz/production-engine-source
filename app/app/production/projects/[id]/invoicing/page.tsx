import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getProjectFinancials } from "@/lib/project-financials";
import {
  allocateBillingSchedule,
  BillingScheduleError,
} from "@/lib/billing-schedule";
import {
  deriveClientInvoiceDisplayStatus,
  summarizeInvoicePayments,
} from "@/lib/client-invoice-payment";
import { formatInvoiceCents } from "@/lib/invoice-display";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import InvoicesTable, { type InvoiceRow } from "@/components/admin/finance/InvoicesTable";
import ProjectInvoiceCreate from "@/components/admin/finance/ProjectInvoiceCreate";
import ReimbursablesPanel, { type ReimbursableRow } from "@/components/admin/finance/ReimbursablesPanel";
import { milestoneReleaseBoard } from "@/lib/billing-milestone-release";
import { INVOICE_STATUS_META } from "@/lib/invoice-display";
import MilestoneReleasePanel from "./MilestoneReleasePanel";

export const metadata = { title: "Project invoices · Production Engine" };

export default async function ProjectInvoicingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await runPageInTenantScope(async () => {
    const project = await prisma.project.findFirst({ where: { id }, select: { id: true, name: true, clientName: true, isExample: true } });
    // Same trap as /app/vendors/[id] had: runPageInTenantScope answers null
    // for "no session", so returning null here would send a signed-in producer
    // to /sign-in. Today the parent layout notFound()s an unreachable project
    // before this page runs, so the bug is latent rather than observable,
    // closed anyway, because the only thing holding it shut is that layout.
    if (!project) return { project: null } as const;
    const [financials, rawInvoices, budget, config, rawReimbursables, board] = await Promise.all([
      getProjectFinancials(project.id),
      prisma.clientInvoice.findMany({
        where: { projectId: project.id },
        include: {
          project: { select: { name: true } },
          payments: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.projectBudget.findFirst({
        where: { projectId: project.id },
        select: {
          id: true,
          contractedBaseCents: true,
          billingTermsJson: true,
          baselineLockedAt: true,
          acceptedEstimate: {
            select: { id: true, estimateNumber: true },
          },
          lineItems: {
            select: { id: true, category: true, description: true },
            orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
          },
        },
      }),
      prisma.tenantConfig.findFirst({
        select: { ianaTimezone: true, currency: true },
      }),
      // The Reimbursement invoice action on this page reads these rows, and
      // until now nothing could write one, so it refused forever.
      prisma.reimbursableExpense.findMany({
        where: { projectId: project.id, deletedAt: null },
        orderBy: [{ incurredAt: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          description: true,
          amountCents: true,
          category: true,
          vendorName: true,
          incurredAt: true,
          markupPercent: true,
          receiptUrl: true,
          budgetLineItemId: true,
          invoicedClientInvoice: { select: { number: true } },
        },
      }),
      milestoneReleaseBoard(project.id),
    ]);
    const timeZone = config?.ianaTimezone || "UTC";
    const now = new Date();
    const invoices: InvoiceRow[] = rawInvoices.map((invoice) => {
      const payment = summarizeInvoicePayments(invoice.totalCents, invoice.payments);
      const status = deriveClientInvoiceDisplayStatus({
        status: invoice.status,
        receivedCents: payment.receivedCents,
        balanceCents: payment.balanceCents,
        dueAt: invoice.dueAt,
        now,
        timeZone,
      });
      return {
        id: invoice.id,
        number: invoice.number,
        projectId: invoice.projectId,
        projectName: invoice.project.name,
        status,
        totalCents: invoice.totalCents,
        receivedCents: payment.receivedCents,
        balanceCents: payment.balanceCents,
        currency: invoice.currency,
        dueAt: invoice.dueAt,
      };
    });
    let milestones: Parameters<typeof ProjectInvoiceCreate>[0]["milestones"] = [];
    let scheduleError: string | null = null;
    if (
      budget?.baselineLockedAt &&
      budget.billingTermsJson &&
      budget.contractedBaseCents
    ) {
      try {
        const allocated = allocateBillingSchedule(
          budget.billingTermsJson,
          budget.contractedBaseCents,
        );
        milestones = allocated.map((milestone) => ({
          ...milestone,
          invoiced: rawInvoices.some(
            (invoice) =>
              invoice.status !== "void" &&
              invoice.billingMilestoneKey === milestone.key,
          ),
        }));
        const allocationByKey = new Map(
          allocated.map((milestone) => [milestone.key, milestone.amountCents]),
        );
        if (
          rawInvoices.some(
            (invoice) =>
              invoice.status !== "void" &&
              invoice.billingMilestoneKey &&
              allocationByKey.get(invoice.billingMilestoneKey) !==
                invoice.subtotalCents,
          )
        ) {
          scheduleError =
            "The accepted value changed after a milestone was invoiced. Edit the remaining schedule so every issued milestone keeps its original amount.";
        }
      } catch (error) {
        scheduleError =
          error instanceof BillingScheduleError
            ? error.message
            : "The billing schedule could not be read.";
      }
    }
    const reimbursables: ReimbursableRow[] = rawReimbursables.map((row) => ({
      id: row.id,
      description: row.description,
      amountCents: row.amountCents,
      category: row.category,
      vendorName: row.vendorName,
      // Date-only, matching how the form sends it: UTC midnight, sliced back.
      incurredAt: row.incurredAt ? row.incurredAt.toISOString().slice(0, 10) : null,
      markupPercent: row.markupPercent,
      receiptUrl: row.receiptUrl,
      budgetLineItemId: row.budgetLineItemId,
      invoiceNumber: row.invoicedClientInvoice?.number ?? null,
    }));
    // The panel shows the same status words as the table below it.
    const releaseBoard = {
      scheduleLocked: board.scheduleLocked,
      deliverables: board.deliverables,
      milestones: board.milestones.map((milestone) => {
        const listed = milestone.invoice ? invoices.find((row) => row.id === milestone.invoice?.id) : null;
        return {
          ...milestone,
          invoice: milestone.invoice
            ? {
                id: milestone.invoice.id,
                number: milestone.invoice.number,
                statusLabel: INVOICE_STATUS_META[listed?.status ?? "draft"].label,
              }
            : null,
        };
      }),
    };
    return {
      project,
      financials,
      invoices,
      releaseBoard,
      reimbursables,
      budgetLines: budget?.lineItems ?? [],
      sourceEstimate: budget?.acceptedEstimate ?? null,
      milestones,
      scheduleError,
      timeZone,
      currency: config?.currency || "USD",
      canSchedule: Boolean(
        budget?.baselineLockedAt &&
          budget.acceptedEstimate &&
          budget.contractedBaseCents &&
          budget.contractedBaseCents > 0,
      ),
    };
  });
  if (data === null) redirect("/sign-in");
  if (!data?.project) notFound();
  const { project, financials, invoices, releaseBoard, reimbursables, budgetLines, sourceEstimate, milestones, scheduleError, timeZone, currency, canSchedule } = data;
  const showMoney = financials.approvedRevenueCents > 0 || financials.invoicedRevenueCents > 0;
  const moneyTiles = [
    { label: "Project value", value: formatInvoiceCents(financials.approvedRevenueCents, currency), toneClass: "text-steel" },
    { label: "Billed", value: formatInvoiceCents(financials.invoicedRevenueCents, currency), toneClass: "text-steel" },
    { label: "Collected", value: formatInvoiceCents(financials.receivedRevenueCents, currency), toneClass: "text-green-400" },
    { label: "Left to bill", value: formatInvoiceCents(financials.remainingToBillCents, currency), toneClass: "text-steel" },
  ];
  return <AdminPaperPage><AdminPaperHeader title="Invoices" summary={`Invoices for ${project.name}. Create one at any point and send it when you are ready.`} meta={invoices.length === 0 ? "0 invoices" : `${invoices.length} ${invoices.length === 1 ? "invoice" : "invoices"}`} />
    {showMoney ? <section className="border-y border-card-border py-3"><dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">{moneyTiles.map((tile) => <div key={tile.label}><dt className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">{tile.label}</dt><dd className={`mt-1 font-[family-name:var(--font-heading)] text-xl tabular-nums ${tile.toneClass}`}>{tile.value}</dd></div>)}</dl>{sourceEstimate ? <div className="mt-3"><Link href={`/app/estimates/${sourceEstimate.id}`} className="text-[10px] uppercase tracking-widest text-muted hover:text-steel">From estimate {sourceEstimate.estimateNumber}</Link></div> : null}</section> : null}
    {scheduleError ? <p className="border-l-2 border-red-400 pl-3 text-xs text-red-400">{scheduleError}</p> : null}
    <ProjectInvoiceCreate projectId={project.id} milestones={milestones} currency={currency} canSchedule={canSchedule} />
    <MilestoneReleasePanel projectId={project.id} scheduleLocked={releaseBoard.scheduleLocked} milestones={releaseBoard.milestones} deliverables={releaseBoard.deliverables} currency={currency} />
    <ReimbursablesPanel projectId={project.id} project={project} reimbursables={reimbursables} budgetLines={budgetLines} />
    <section className="space-y-3"><h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">This project&rsquo;s invoices</h2>
      {/*
        The bare label used to render inside the table body, so a project that
        had never billed got four column headers over one grey line. The table
        itself is what has nothing to show, so it steps aside for a state that
        says where an invoice comes from.
      */}
      {invoices.length === 0 ? (
        <EmptyState
          title="No invoices on this project yet."
          detail="Invoices are raised here, not on the client. Set a billing schedule above and each milestone becomes an invoice you send when you hit it, drawn from the accepted project value so the totals reconcile; a custom invoice covers anything outside that schedule. What you send and what comes back feeds the Billed and Collected figures at the top of this page."
        />
      ) : (
        <InvoicesTable rows={invoices} showProject={false} timeZone={timeZone} />
      )}
    </section>
  </AdminPaperPage>;
}
