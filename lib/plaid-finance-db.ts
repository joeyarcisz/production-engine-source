/**
 * The bank feed in the workspace's money areas: deposit suggestions on client
 * invoices, payment suggestions on crew bills, the Uncoded bank spend inbox,
 * merchant rules, the cash outlook and a project's bank activity.
 *
 * Every function runs inside a tenant scope (the scoped `prisma` client adds
 * the tenant filter). Plaid is read-only and money never moves: recording a
 * client payment goes through lib/client-invoice-payment.ts, marking a crew
 * bill paid goes through lib/crew-invoice-mark-paid.ts, and coding spend
 * creates an ActualizationEntry the same way a paid vendor invoice does
 * (lib/vendor-invoice-actualization.ts). Each of those is a producer's click;
 * nothing here posts on its own.
 */
import { Prisma, type PlaidTransactionReview } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant, withTenant } from "@/lib/tenant-context";
import {
  ClientInvoicePaymentError,
  recordClientInvoicePayment,
  summarizeInvoicePayments,
} from "@/lib/client-invoice-payment";
import { logError } from "@/lib/logger";
import { assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { resolveCrewInvoiceCents } from "@/lib/crew-invoice-amount";
import { transitionCrewInvoiceToPaid } from "@/lib/crew-invoice-mark-paid";
import { persistActualizationSummary } from "@/lib/actualization-summary";
import { syncReceiptActualization } from "@/lib/receipt-actualization";
import { reconcileHotCostActuals } from "@/lib/hot-cost-settlement";
import { isExampleProject } from "@/lib/example-project";
import { ON_SET_PROJECT_STATUSES } from "@/lib/on-set";
import {
  accountCashCents,
  budgetLineForBankCategory,
  budgetLineForCategory,
  chargesForReceipt,
  computeCashOutlook,
  countsAsCash,
  matchWithdrawalsToCrewBills,
  merchantKey,
  outflowCents,
  pickChargeForReceipt,
  ruleForTransaction,
  suggestProjectsForDate,
  type CashOutlook,
  type ChargeLike,
  type OutlookItem,
} from "@/lib/plaid-finance";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back suggestions and the inbox look. */
const LOOKBACK_DAYS = 180;
/** Prep days before a project's start that its charges can fall in (suggestProjectsForDate's default). */
const PREP_DAYS = 14;

export class PlaidFinanceError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
    this.name = "PlaidFinanceError";
  }
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function since(days = LOOKBACK_DAYS): Date {
  return new Date(Date.now() - days * DAY_MS);
}

function describe(t: { merchantName: string | null; name: string }): string {
  return t.merchantName?.trim() || t.name;
}

async function upsertReview(
  transactionId: string,
  create: Omit<Prisma.PlaidTransactionReviewUncheckedCreateInput, "tenantId" | "transactionId">,
  update: Prisma.PlaidTransactionReviewUncheckedUpdateInput,
  db: Pick<typeof prisma, "plaidTransactionReview"> = prisma,
) {
  const { tenantId } = requireTenant();
  return db.plaidTransactionReview.upsert({
    where: { tenantId_transactionId: { tenantId, transactionId } },
    create: { tenantId, transactionId, ...create },
    update,
  });
}

async function reviewsFor(transactionIds: string[]) {
  if (transactionIds.length === 0) return new Map<string, Awaited<ReturnType<typeof prisma.plaidTransactionReview.findMany>>[number]>();
  const rows = await prisma.plaidTransactionReview.findMany({ where: { transactionId: { in: transactionIds } } });
  return new Map(rows.map((row) => [row.transactionId, row]));
}

// ---------------------------------------------------------------------------
// 1. Client invoices: a matched deposit, recorded by one click
// ---------------------------------------------------------------------------

export type DepositSuggestion = {
  transactionId: string;
  date: string;
  amountCents: number;
  description: string;
  accountName: string | null;
  recordedPaymentId: string | null;
};

/** The deposit the matcher paired with this invoice, if there is one. */
export async function loadDepositSuggestion(invoiceId: string): Promise<DepositSuggestion | null> {
  const t = await prisma.plaidTransaction.findFirst({
    where: { matchedClientInvoiceId: invoiceId, removedAt: null },
    orderBy: { date: "asc" },
    select: {
      transactionId: true,
      date: true,
      amount: true,
      name: true,
      merchantName: true,
      account: { select: { name: true, mask: true } },
    },
  });
  if (!t) return null;
  const review = await prisma.plaidTransactionReview.findFirst({
    where: { transactionId: t.transactionId },
    select: { recordedClientPaymentId: true },
  });
  return {
    transactionId: t.transactionId,
    date: dateKey(t.date),
    amountCents: Math.round(-t.amount.toNumber() * 100),
    description: describe(t),
    accountName: t.account ? `${t.account.name}${t.account.mask ? ` (${t.account.mask})` : ""}` : null,
    recordedPaymentId: review?.recordedClientPaymentId ?? null,
  };
}

/**
 * Records the matched deposit as a payment through the one client payment
 * path, dated the day the bank shows it and referencing the bank
 * transaction. The idempotency key is the bank transaction, so a double
 * click or a retry records it once.
 */
export async function recordDepositAsPayment(input: { invoiceId: string; transactionId: string; userId: string }) {
  await assertRelationTenantOrThrow(prisma.clientInvoice, input.invoiceId, "Invoice").catch(() => {
    throw new PlaidFinanceError("Invoice not found.", 404);
  });
  const t = await prisma.plaidTransaction.findFirst({
    where: { transactionId: input.transactionId, matchedClientInvoiceId: input.invoiceId, removedAt: null },
    select: { transactionId: true, date: true, amount: true, name: true, merchantName: true },
  });
  if (!t) throw new PlaidFinanceError("That deposit is no longer matched to this invoice.", 404);
  const amountCents = Math.round(-t.amount.toNumber() * 100);
  if (amountCents <= 0) throw new PlaidFinanceError("That bank transaction is not a deposit.");
  const result = await recordClientInvoicePayment({
    invoiceId: input.invoiceId,
    amountCents,
    receivedAt: new Date(`${dateKey(t.date)}T12:00:00Z`),
    method: "OTHER",
    reference: `Bank deposit ${dateKey(t.date)}: ${describe(t)}`.slice(0, 500),
    note: `Recorded from the connected bank feed (Plaid transaction ${t.transactionId}).`,
    idempotencyKey: `plaid-deposit:${t.transactionId}`,
    createdByUserId: input.userId,
  });
  await upsertReview(
    t.transactionId,
    { recordedClientPaymentId: result.payment.id },
    { recordedClientPaymentId: result.payment.id },
  );
  return result;
}

/** "Not this invoice": unpairs the deposit and keeps the matcher from pairing it again. */
export async function dismissDepositSuggestion(input: { invoiceId: string; transactionId: string }): Promise<boolean> {
  const updated = await prisma.plaidTransaction.updateMany({
    where: { transactionId: input.transactionId, matchedClientInvoiceId: input.invoiceId },
    data: { matchedClientInvoiceId: null },
  });
  if (updated.count === 0) return false;
  await upsertReview(
    input.transactionId,
    { dismissedClientInvoiceIds: [input.invoiceId] },
    { dismissedClientInvoiceIds: { push: input.invoiceId } },
  );
  return true;
}

// ---------------------------------------------------------------------------
// 2. Crew bills: a withdrawal that looks like the payment
// ---------------------------------------------------------------------------

export type CrewBillSuggestion = {
  transactionId: string;
  date: string;
  amountCents: number;
  description: string;
  crewInvoiceId: string;
  crewMemberName: string;
  projectId: string | null;
  projectName: string | null;
  unique: boolean;
};

async function openCrewBills() {
  const rows = await prisma.crewInvoice.findMany({
    where: { status: "SENT", paidAt: null },
    select: {
      id: true,
      createdAt: true,
      crewMemberId: true,
      documentId: true,
      crewMember: { select: { name: true } },
      document: { select: { projectId: true, formData: true, project: { select: { name: true } } } },
    },
  });
  return rows.flatMap((row) => {
    const amount = resolveCrewInvoiceCents(row.document.formData);
    if (!amount.resolved || amount.cents <= 0) return [];
    return [{ ...row, amountCents: amount.cents }];
  });
}

async function recentWithdrawals() {
  return prisma.plaidTransaction.findMany({
    where: { removedAt: null, pending: false, amount: { gt: 0 }, date: { gte: since() } },
    select: { transactionId: true, date: true, amount: true, name: true, merchantName: true },
  });
}

export async function listCrewBillSuggestions(): Promise<CrewBillSuggestion[]> {
  const [bills, withdrawals] = await Promise.all([openCrewBills(), recentWithdrawals()]);
  if (bills.length === 0 || withdrawals.length === 0) return [];
  const reviews = await reviewsFor(withdrawals.map((w) => w.transactionId));
  const open = withdrawals.filter((w) => {
    const review = reviews.get(w.transactionId);
    return !review?.disposition && !review?.paidCrewInvoiceId;
  });
  const matches = matchWithdrawalsToCrewBills(
    open.map((w) => ({
      transactionId: w.transactionId,
      amount: w.amount.toNumber(),
      date: w.date,
      dismissedCrewInvoiceIds: reviews.get(w.transactionId)?.dismissedCrewInvoiceIds ?? [],
    })),
    bills.map((b) => ({ id: b.id, amountCents: b.amountCents, raisedAt: b.createdAt })),
  );
  const billById = new Map(bills.map((b) => [b.id, b]));
  const txById = new Map(open.map((w) => [w.transactionId, w]));
  return matches.map((match) => {
    const bill = billById.get(match.crewInvoiceId)!;
    const t = txById.get(match.transactionId)!;
    return {
      transactionId: t.transactionId,
      date: dateKey(t.date),
      amountCents: outflowCents(t.amount.toNumber()) ?? 0,
      description: describe(t),
      crewInvoiceId: bill.id,
      crewMemberName: bill.crewMember.name,
      projectId: bill.document.projectId,
      projectName: bill.document.project?.name ?? null,
      unique: match.unique,
    };
  });
}

/**
 * Marks a crew bill paid from a matched withdrawal, through the same guarded
 * transition the crew invoice PATCH uses, dated the day the bank shows it.
 * Refused unless the pair is still a UNIQUE match: an ambiguous one stays a
 * suggestion for the producer to settle by hand.
 */
export async function markCrewBillPaidFromBank(input: { crewInvoiceId: string; transactionId: string }) {
  const suggestions = await listCrewBillSuggestions();
  const match = suggestions.find(
    (s) => s.crewInvoiceId === input.crewInvoiceId && s.transactionId === input.transactionId,
  );
  if (!match) throw new PlaidFinanceError("That bank payment no longer matches this crew bill.", 404);
  if (!match.unique) {
    throw new PlaidFinanceError("More than one crew bill or payment fits this amount. Mark the right bill paid on Crew invoices.");
  }
  const existing = await prisma.crewInvoice.findFirst({
    where: { id: input.crewInvoiceId },
    select: {
      id: true,
      crewMemberId: true,
      documentId: true,
      document: { select: { projectId: true } },
      crewMember: { select: { name: true } },
    },
  });
  if (!existing) throw new PlaidFinanceError("Crew invoice not found.", 404);
  if (!existing.document.projectId) {
    throw new PlaidFinanceError("A project-linked invoice with a positive total is required before marking paid");
  }
  const paidAt = new Date(`${match.date}T12:00:00Z`);
  const changed = await prisma.$transaction(async (tx) => {
    const done = await transitionCrewInvoiceToPaid(tx, existing, {
      amountCents: match.amountCents,
      paidAt,
      data: { paidNote: `Paid by bank withdrawal on ${match.date}: ${match.description}`.slice(0, 2000) },
    });
    if (done) {
      await upsertReview(match.transactionId, { paidCrewInvoiceId: existing.id }, { paidCrewInvoiceId: existing.id }, tx);
    }
    return done;
  });
  if (!changed) throw new PlaidFinanceError("That crew bill is already marked paid.");
  return { crewInvoiceId: existing.id, paidAt: paidAt.toISOString() };
}

export async function dismissCrewBillSuggestion(input: { crewInvoiceId: string; transactionId: string }) {
  await upsertReview(
    input.transactionId,
    { dismissedCrewInvoiceIds: [input.crewInvoiceId] },
    { dismissedCrewInvoiceIds: { push: input.crewInvoiceId } },
  );
}

// ---------------------------------------------------------------------------
// 3. Uncoded bank spend
// ---------------------------------------------------------------------------

export type UncodedSpendRow = {
  transactionId: string;
  date: string;
  amountCents: number;
  description: string;
  bankCategory: string | null;
  pending: boolean;
  accountName: string | null;
  rule: { id: string; merchantLabel: string; category: string | null; markPersonal: boolean } | null;
  suggestedProject: { id: string; name: string; reason: string } | null;
  otherProjects: { id: string; name: string }[];
  suggestedBudgetLine: { id: string; label: string; category: string } | null;
  /** Receipts already in Production Engine that this charge could be. */
  receipts: { id: string; vendorName: string | null; description: string; projectName: string }[];
};

async function activeProjectWindows() {
  const projects = await prisma.project.findMany({
    where: { deletedAt: null, startDate: { not: null }, status: { notIn: ["ARCHIVED", "archived"] } },
    select: { id: true, name: true, startDate: true, endDate: true },
  });
  return projects.filter((p) => !isExampleProject(p.id));
}

/**
 * Outgoing bank transactions nobody has dealt with: not coded, not marked
 * personal or ignored, and not recorded as a crew bill payment. Each carries
 * its suggestions: a merchant rule's category, the project whose prep or
 * shoot dates hold it, and that project's budget line for the category.
 */
export async function listUncodedSpend(limit = 200): Promise<{ rows: UncodedSpendRow[]; total: number }> {
  const candidates = await prisma.plaidTransaction.findMany({
    // A withdrawal already matched to a vendor bill is not uncoded.
    where: { removedAt: null, amount: { gt: 0 }, date: { gte: since() }, matchedVendorInvoiceId: null },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: {
      transactionId: true,
      date: true,
      amount: true,
      name: true,
      merchantName: true,
      category: true,
      pending: true,
      account: { select: { name: true, mask: true } },
    },
  });
  const reviews = await reviewsFor(candidates.map((c) => c.transactionId));
  const receiptLines = await liveReceiptLines([...reviews.values()].map((r) => r.reimbursableExpenseId));
  const uncoded = candidates.filter((c) => {
    const review = reviews.get(c.transactionId);
    if (review?.paidCrewInvoiceId) return false;
    if (review?.disposition === "receipt") {
      // A charge whose receipt was deleted is back in the inbox, and so is one
      // whose receipt has no budget line and that is not coded itself: nothing
      // books it yet.
      const line = receiptLines.get(review.reimbursableExpenseId ?? "");
      if (line === undefined) return true;
      return !line && !review.actualizationEntryId;
    }
    return !review?.disposition;
  });
  const page = uncoded.slice(0, limit);
  const [rules, projects] = await Promise.all([
    prisma.plaidMerchantRule.findMany({ orderBy: { merchantLabel: "asc" } }),
    activeProjectWindows(),
  ]);
  const suggestionsByTx = new Map(page.map((t) => [t.transactionId, suggestProjectsForDate(t.date, projects)]));
  const projectIds = [...new Set([...suggestionsByTx.values()].flatMap((list) => list.slice(0, 1).map((s) => s.projectId)))];
  const lines = projectIds.length
    ? await prisma.budgetLineItem.findMany({
        where: { budget: { projectId: { in: projectIds } } },
        select: { id: true, category: true, description: true, sortOrder: true, budget: { select: { projectId: true } } },
      })
    : [];
  const receiptsByTx = await receiptCandidatesFor(page);
  const rows = page.map((t): UncodedSpendRow => {
    const rule = ruleForTransaction(t, rules);
    const projectsHere = suggestionsByTx.get(t.transactionId) ?? [];
    const top = projectsHere[0] ?? null;
    const projectLines = top ? lines.filter((l) => l.budget.projectId === top.projectId) : [];
    // A merchant rule is the producer's own word; the bank's category is a guess.
    const line = top
      ? (rule?.category ? budgetLineForCategory(rule.category, projectLines) : null) ??
        budgetLineForBankCategory(t.category, projectLines)
      : null;
    return {
      transactionId: t.transactionId,
      date: dateKey(t.date),
      amountCents: outflowCents(t.amount.toNumber()) ?? 0,
      description: describe(t),
      bankCategory: t.category,
      pending: t.pending,
      accountName: t.account ? `${t.account.name}${t.account.mask ? ` (${t.account.mask})` : ""}` : null,
      rule: rule
        ? { id: rule.id, merchantLabel: rule.merchantLabel, category: rule.category, markPersonal: rule.markPersonal }
        : null,
      suggestedProject: top ? { id: top.projectId, name: top.projectName, reason: top.reason } : null,
      otherProjects: projectsHere.slice(1).map((p) => ({ id: p.projectId, name: p.projectName })),
      suggestedBudgetLine: line ? { id: line.id, label: line.description, category: line.category } : null,
      receipts: receiptsByTx.get(t.transactionId) ?? [],
    };
  });
  return { rows, total: uncoded.length };
}

export async function refreshSummaries(projectIds: Iterable<string>) {
  const { tenantId } = requireTenant();
  for (const projectId of new Set(projectIds)) {
    await withTenant({ tenantId }, async () => {
      // A coded charge or a receipt can be a hot cost's purchase; the hot
      // cost then stops booking its own actual (lib/hot-cost-settlement.ts).
      try {
        await reconcileHotCostActuals(projectId);
      } catch (error) {
        logError({ route: "plaid-finance refreshSummaries (hot costs)" }, error);
      }
      await persistActualizationSummary(projectId);
    });
  }
}

/**
 * A withdrawal that paid a vendor invoice is on the books as that invoice
 * (lib/vendor-invoice-actualization.ts). If the producer had coded it before
 * the invoice matched, the coded actual goes, so the one payment counts once.
 * Returns the project whose books changed.
 */
export async function releaseCodedChargeToVendorInvoice(
  tx: Pick<typeof prisma, "plaidTransactionReview" | "actualizationEntry">,
  transactionId: string,
): Promise<string | null> {
  const review = await tx.plaidTransactionReview.findFirst({ where: { transactionId } });
  if (review?.disposition !== "coded" || !review.actualizationEntryId) return null;
  await tx.actualizationEntry.deleteMany({ where: { id: review.actualizationEntryId } });
  const fields = {
    disposition: null,
    projectId: null,
    budgetLineItemId: null,
    actualizationEntryId: null,
    codedByUserId: null,
    codedAt: null,
  };
  await upsertReview(transactionId, fields, fields, tx);
  return review.projectId;
}

/**
 * Codes outgoing transactions to a project and, optionally, a budget line.
 * Each becomes an ActualizationEntry with no estimate and the bank amount as
 * the actual, the shape a paid vendor invoice lands as. Recoding replaces the
 * earlier entry rather than adding a second.
 */
export async function codeSpend(input: {
  transactionIds: string[];
  projectId: string;
  budgetLineItemId?: string | null;
  userId: string;
}): Promise<{ coded: number }> {
  const { tenantId } = requireTenant();
  const project = await prisma.project.findFirst({
    where: { id: input.projectId, deletedAt: null },
    select: { id: true },
  });
  if (!project) throw new PlaidFinanceError("Project not found.", 404);
  const line = input.budgetLineItemId
    ? await prisma.budgetLineItem.findFirst({
        where: { id: input.budgetLineItemId, budget: { projectId: project.id } },
        select: { id: true, category: true },
      })
    : null;
  if (input.budgetLineItemId && !line) throw new PlaidFinanceError("That budget line is not on this project.", 404);

  const transactions = await prisma.plaidTransaction.findMany({
    where: { transactionId: { in: input.transactionIds }, removedAt: null },
    select: { transactionId: true, date: true, amount: true, name: true, merchantName: true, matchedVendorInvoiceId: true },
  });
  if (transactions.length !== new Set(input.transactionIds).size) {
    throw new PlaidFinanceError("One of those bank transactions is no longer in the feed.", 404);
  }
  const touched = new Set<string>([project.id]);
  await prisma.$transaction(async (tx) => {
    for (const t of transactions) {
      const cents = outflowCents(t.amount.toNumber());
      if (cents === null) throw new PlaidFinanceError("Only money going out can be coded to a project.", 400);
      const prior = await tx.plaidTransactionReview.findFirst({ where: { transactionId: t.transactionId } });
      if (prior?.paidCrewInvoiceId) throw new PlaidFinanceError("That withdrawal already paid a crew bill.");
      if (t.matchedVendorInvoiceId) throw new PlaidFinanceError("That charge already paid a vendor invoice.");
      // A receipt with a budget line books the purchase; one without leaves
      // the charge to be coded, and the link stays.
      let keptReceiptId: string | null = null;
      if (prior?.disposition === "receipt" && prior.reimbursableExpenseId) {
        const receipt = await tx.reimbursableExpense.findFirst({
          where: { id: prior.reimbursableExpenseId, deletedAt: null },
          select: { id: true, budgetLineItemId: true },
        });
        if (receipt?.budgetLineItemId) throw new PlaidFinanceError("That charge is already on the books through its receipt.");
        keptReceiptId = receipt?.id ?? null;
      }
      if (prior?.actualizationEntryId) {
        if (prior.projectId) touched.add(prior.projectId);
        await tx.actualizationEntry.deleteMany({ where: { id: prior.actualizationEntryId } });
      }
      const entry = await tx.actualizationEntry.create({
        data: {
          tenantId,
          projectId: project.id,
          budgetLineItemId: line?.id ?? null,
          department: line?.category || "Bank spend",
          label: `Bank: ${describe(t)} (${dateKey(t.date)})`.slice(0, 300),
          estimateCents: 0,
          actualCents: cents,
          varianceCents: cents,
        },
        select: { id: true },
      });
      const fields = {
        disposition: keptReceiptId ? "receipt" : "coded",
        projectId: project.id,
        budgetLineItemId: line?.id ?? null,
        actualizationEntryId: entry.id,
        reimbursableExpenseId: keptReceiptId,
        codedByUserId: input.userId,
        codedAt: new Date(),
      };
      await upsertReview(t.transactionId, fields, fields, tx);
    }
  });
  await refreshSummaries(touched);
  return { coded: transactions.length };
}

/**
 * Personal, ignored, or back to the inbox (null). A coded transaction loses
 * its actual in the same step, so a charge is never both personal and on a
 * project's books.
 */
export async function setSpendDisposition(input: {
  transactionIds: string[];
  disposition: "personal" | "ignored" | null;
  userId: string;
}): Promise<{ updated: number }> {
  const touched = new Set<string>();
  await prisma.$transaction(async (tx) => {
    for (const transactionId of new Set(input.transactionIds)) {
      const prior = await tx.plaidTransactionReview.findFirst({ where: { transactionId } });
      if (prior?.paidCrewInvoiceId) throw new PlaidFinanceError("That withdrawal already paid a crew bill.");
      if (prior?.actualizationEntryId) {
        if (prior.projectId) touched.add(prior.projectId);
        await tx.actualizationEntry.deleteMany({ where: { id: prior.actualizationEntryId } });
      }
      const fields = {
        disposition: input.disposition,
        projectId: null,
        budgetLineItemId: null,
        actualizationEntryId: null,
        reimbursableExpenseId: null,
        codedByUserId: input.disposition ? input.userId : null,
        codedAt: input.disposition ? new Date() : null,
        ...NO_NOTE,
      };
      await upsertReview(transactionId, fields, fields, tx);
    }
  });
  await refreshSummaries(touched);
  return { updated: new Set(input.transactionIds).size };
}

const NO_NOTE = { noReceiptNote: null, noReceiptByUserId: null, noReceiptAt: null };

/**
 * A charge that will never have a receipt (a parking app, a pump that printed
 * nothing, a slip lost on set): puts it on this project's books if it is not
 * there yet, and records why there is no receipt. That note is the
 * missing-receipt affidavit an accountant asks for at wrap, and it takes the
 * charge off On set's no-receipt list. Returns whether the charge was coded.
 */
export async function recordNoReceipt(input: {
  transactionId: string;
  projectId: string;
  budgetLineItemId?: string | null;
  note: string;
  userId: string;
}): Promise<{ coded: boolean }> {
  const note = input.note.trim();
  if (!note) throw new PlaidFinanceError("Say what it was for and why there is no receipt.", 400);
  const prior = await prisma.plaidTransactionReview.findFirst({ where: { transactionId: input.transactionId } });
  if (prior?.disposition === "personal" || prior?.disposition === "ignored") {
    throw new PlaidFinanceError("That charge is marked personal or ignored. Put it back in the bank inbox first.");
  }
  if (prior?.disposition === "receipt" && (await liveReceiptIds([prior.reimbursableExpenseId])).size > 0) {
    throw new PlaidFinanceError("That charge already has its receipt.");
  }
  const onThisJob = prior?.disposition === "coded" && prior.projectId === input.projectId;
  if (prior?.disposition === "coded" && !onThisJob) throw new PlaidFinanceError("That charge is on another job's books.");
  if (!onThisJob) {
    await codeSpend({
      transactionIds: [input.transactionId],
      projectId: input.projectId,
      budgetLineItemId: input.budgetLineItemId ?? null,
      userId: input.userId,
    });
  }
  await prisma.plaidTransactionReview.updateMany({
    where: { transactionId: input.transactionId },
    data: { noReceiptNote: note.slice(0, 500), noReceiptByUserId: input.userId, noReceiptAt: new Date() },
  });
  return { coded: !onThisJob };
}

/** Takes the no-receipt note off a charge, so it asks for its receipt again. */
export async function clearNoReceipt(transactionId: string): Promise<void> {
  await prisma.plaidTransactionReview.updateMany({ where: { transactionId }, data: NO_NOTE });
}

// ---------------------------------------------------------------------------
// 4b. Receipts and card charges: one purchase, one actual
// ---------------------------------------------------------------------------

/** How far back receipts are matched to card charges. */
const RECEIPT_LOOKBACK_DAYS = 60;

/** Receipt ids, of those given, that still exist. */
async function liveReceiptIds(ids: (string | null | undefined)[]): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Set();
  const rows = await prisma.reimbursableExpense.findMany({
    where: { id: { in: wanted }, deletedAt: null },
    select: { id: true },
  });
  return new Set(rows.map((row) => row.id));
}

/** Live receipts' budget lines (null when a receipt has none); deleted receipts are absent. */
async function liveReceiptLines(ids: (string | null | undefined)[]): Promise<Map<string, string | null>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map();
  const rows = await prisma.reimbursableExpense.findMany({
    where: { id: { in: wanted }, deletedAt: null },
    select: { id: true, budgetLineItemId: true },
  });
  return new Map(rows.map((row) => [row.id, row.budgetLineItemId]));
}

type OpenCharge = ChargeLike & { category: string | null; review: PlaidTransactionReview | null };

/**
 * Outgoing card charges a receipt could still claim: not removed, not a
 * vendor bill's payment, not a crew bill's, not set aside as personal or
 * ignored, and not already some live receipt's. Coded charges stay in:
 * a receipt that turns up after the charge was coded replaces the charge's
 * own actual rather than doubling it.
 */
async function openCharges(
  from: Date,
  until: Date,
  options: { postedOnly?: boolean; alsoTransactionIds?: string[] } = {},
): Promise<OpenCharge[]> {
  const also = options.alsoTransactionIds ?? [];
  const rows = await prisma.plaidTransaction.findMany({
    where: {
      removedAt: null,
      amount: { gt: 0 },
      matchedVendorInvoiceId: null,
      // The date window, plus any named charges wherever they fall.
      ...(also.length
        ? { OR: [{ date: { gte: from, lte: until } }, { transactionId: { in: also } }] }
        : { date: { gte: from, lte: until } }),
      // Plaid gives a pending charge a new id when it posts, so a link to the
      // pending one would be left on a removed row.
      ...(options.postedOnly ? { pending: false } : {}),
    },
    orderBy: { date: "desc" },
    select: { transactionId: true, date: true, amount: true, name: true, merchantName: true, category: true },
  });
  const reviews = await reviewsFor(rows.map((row) => row.transactionId));
  const live = await liveReceiptIds([...reviews.values()].map((r) => r.reimbursableExpenseId));
  const open: OpenCharge[] = [];
  for (const row of rows) {
    const review = reviews.get(row.transactionId) ?? null;
    if (review?.paidCrewInvoiceId) continue;
    if (review?.disposition === "personal" || review?.disposition === "ignored") continue;
    if (review?.disposition === "receipt" && live.has(review.reimbursableExpenseId ?? "")) continue;
    const amountCents = outflowCents(row.amount.toNumber());
    if (amountCents === null) continue;
    open.push({
      transactionId: row.transactionId,
      date: row.date,
      amountCents,
      name: row.name,
      merchantName: row.merchantName,
      category: row.category,
      review,
    });
  }
  return open;
}

function receiptDate(receipt: { incurredAt: Date | null; createdAt: Date }): Date {
  return receipt.incurredAt ?? receipt.createdAt;
}

/** Receipts not yet linked to a charge, from the lookback window. */
async function unlinkedReceipts(projectId?: string) {
  const receipts = await prisma.reimbursableExpense.findMany({
    where: {
      deletedAt: null,
      amountCents: { gt: 0 },
      // Paid out of pocket by crew: there is no company card charge to find.
      paidByName: null,
      ...(projectId ? { projectId } : {}),
      OR: [{ incurredAt: { gte: since(RECEIPT_LOOKBACK_DAYS) } }, { incurredAt: null, createdAt: { gte: since(RECEIPT_LOOKBACK_DAYS) } }],
    },
    select: {
      id: true,
      projectId: true,
      amountCents: true,
      incurredAt: true,
      createdAt: true,
      vendorName: true,
      description: true,
      budgetLineItemId: true,
      project: { select: { name: true } },
    },
  });
  if (receipts.length === 0) return [];
  const taken = await takenReceiptIds(receipts.map((r) => r.id));
  return receipts.filter((r) => !taken.has(r.id));
}

/** Receipts, of those given, linked to a card charge that is still in the feed. */
async function takenReceiptIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const links = await prisma.plaidTransactionReview.findMany({
    where: { disposition: "receipt", reimbursableExpenseId: { in: ids } },
    select: { transactionId: true, reimbursableExpenseId: true },
  });
  if (links.length === 0) return new Set();
  const live = await prisma.plaidTransaction.findMany({
    where: { transactionId: { in: links.map((l) => l.transactionId) }, removedAt: null },
    select: { transactionId: true },
  });
  const liveIds = new Set(live.map((t) => t.transactionId));
  return new Set(links.filter((l) => liveIds.has(l.transactionId)).map((l) => l.reimbursableExpenseId as string));
}

/** For each inbox charge, the unlinked receipts it could be. */
async function receiptCandidatesFor(charges: { transactionId: string; date: Date; amount: Prisma.Decimal; name: string; merchantName: string | null }[]) {
  const out = new Map<string, UncodedSpendRow["receipts"]>();
  if (charges.length === 0) return out;
  const receipts = await unlinkedReceipts();
  const chargeLikes: ChargeLike[] = charges.map((c) => ({
    transactionId: c.transactionId,
    date: c.date,
    amountCents: outflowCents(c.amount.toNumber()) ?? 0,
    name: c.name,
    merchantName: c.merchantName,
  }));
  for (const receipt of receipts) {
    const hits = chargesForReceipt(
      { id: receipt.id, amountCents: receipt.amountCents, date: receiptDate(receipt), vendorName: receipt.vendorName },
      chargeLikes,
    );
    for (const hit of hits) {
      const list = out.get(hit.transactionId) ?? [];
      list.push({ id: receipt.id, vendorName: receipt.vendorName, description: receipt.description, projectName: receipt.project.name });
      out.set(hit.transactionId, list);
    }
  }
  return out;
}

/**
 * Makes a card charge and a receipt one purchase, booked once. A receipt with
 * a budget line is the actual of record (it carries the image, the vendor and
 * the line), so any actual the charge booked of its own is removed. A receipt
 * with no line takes the charge's line when the charge was coded to one on
 * the receipt's project. Otherwise the receipt books nothing, so the charge
 * keeps its own coding (or stays in the inbox to be coded) and the spend is
 * never dropped.
 */
export async function linkReceiptToCharge(input: {
  transactionId: string;
  reimbursableExpenseId: string;
  userId: string | null;
  /** When true the amounts must agree to the cent (a click from the charge's own row). */
  requireSameAmount?: boolean;
}): Promise<{ projectId: string }> {
  const { tenantId } = requireTenant();
  const touched = new Set<string>();
  const projectId = await prisma.$transaction(async (tx) => {
    const receipt = await tx.reimbursableExpense.findFirst({
      where: { id: input.reimbursableExpenseId, deletedAt: null },
      select: { id: true, projectId: true, amountCents: true, budgetLineItemId: true, paidByName: true },
    });
    if (!receipt) throw new PlaidFinanceError("Receipt not found.", 404);
    if (receipt.paidByName) {
      throw new PlaidFinanceError(`${receipt.paidByName} paid that receipt out of pocket, so it has no company card charge.`);
    }
    const charge = await tx.plaidTransaction.findFirst({
      where: { transactionId: input.transactionId, removedAt: null },
      select: { amount: true, matchedVendorInvoiceId: true },
    });
    if (!charge) throw new PlaidFinanceError("That bank transaction is no longer in the feed.", 404);
    const cents = outflowCents(charge.amount.toNumber());
    if (cents === null) throw new PlaidFinanceError("Only money going out can be a receipt's charge.", 400);
    if (charge.matchedVendorInvoiceId) throw new PlaidFinanceError("That charge already paid a vendor invoice.");
    if (input.requireSameAmount && cents !== receipt.amountCents) {
      throw new PlaidFinanceError(`The card charge was ${formatCents(cents)}. Use that amount so the books match the bank.`, 400);
    }
    const others = await tx.plaidTransactionReview.findMany({
      where: { disposition: "receipt", reimbursableExpenseId: receipt.id, NOT: { transactionId: input.transactionId } },
      select: { transactionId: true },
    });
    if (others.length > 0) {
      const liveOther = await tx.plaidTransaction.findFirst({
        where: { transactionId: { in: others.map((o) => o.transactionId) }, removedAt: null },
        select: { transactionId: true },
      });
      if (liveOther) throw new PlaidFinanceError("That receipt is already linked to another card charge.");
    }
    const prior = await tx.plaidTransactionReview.findFirst({ where: { transactionId: input.transactionId } });
    if (prior?.paidCrewInvoiceId) throw new PlaidFinanceError("That withdrawal already paid a crew bill.");
    const takesLine = !receipt.budgetLineItemId && Boolean(prior?.budgetLineItemId) && prior?.projectId === receipt.projectId;
    const receiptBooks = Boolean(receipt.budgetLineItemId) || takesLine;
    if (receiptBooks && prior?.actualizationEntryId) {
      if (prior.projectId) touched.add(prior.projectId);
      await tx.actualizationEntry.deleteMany({ where: { id: prior.actualizationEntryId } });
    }
    if (takesLine) {
      await tx.reimbursableExpense.update({ where: { id: receipt.id }, data: { budgetLineItemId: prior?.budgetLineItemId } });
      await syncReceiptActualization(tx, { tenantId, reimbursableExpenseId: receipt.id });
    }
    const keepsCharge = !receiptBooks && Boolean(prior?.actualizationEntryId);
    const fields = {
      disposition: "receipt",
      projectId: keepsCharge ? prior?.projectId ?? null : receipt.projectId,
      budgetLineItemId: keepsCharge ? prior?.budgetLineItemId ?? null : null,
      actualizationEntryId: keepsCharge ? prior?.actualizationEntryId ?? null : null,
      reimbursableExpenseId: receipt.id,
      codedByUserId: input.userId,
      codedAt: new Date(),
      // The receipt turned up, so the note saying there is none no longer holds.
      ...NO_NOTE,
    };
    await upsertReview(input.transactionId, fields, fields, tx);
    return receipt.projectId;
  });
  touched.add(projectId);
  await refreshSummaries(touched);
  return { projectId };
}

function formatCents(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

/**
 * Links a new receipt to its card charge when exactly one charge fits
 * (lib/plaid-finance.ts pickChargeForReceipt). Returns the charge's id, or
 * null when none or several fit; those wait for the producer.
 */
export async function autoLinkReceipt(reimbursableExpenseId: string, userId: string | null): Promise<string | null> {
  const receipt = await prisma.reimbursableExpense.findFirst({
    where: { id: reimbursableExpenseId, deletedAt: null, paidByName: null },
    select: { id: true, amountCents: true, incurredAt: true, createdAt: true, vendorName: true },
  });
  if (!receipt || receipt.amountCents <= 0) return null;
  if ((await takenReceiptIds([receipt.id])).size > 0) return null;
  const date = receiptDate(receipt);
  const charges = await openCharges(new Date(date.getTime() - 2 * DAY_MS), new Date(date.getTime() + 7 * DAY_MS), {
    postedOnly: true,
  });
  const match = pickChargeForReceipt(
    { id: receipt.id, amountCents: receipt.amountCents, date, vendorName: receipt.vendorName },
    charges.filter((c) => !c.review?.dismissedReceiptIds.includes(receipt.id)),
  );
  if (!match) return null;
  await linkReceiptToCharge({ transactionId: match.transactionId, reimbursableExpenseId: receipt.id, userId });
  return match.transactionId;
}

/** After a sync: link every recent unlinked receipt that now has exactly one charge. */
export async function autoLinkRecentReceipts(): Promise<number> {
  let linked = 0;
  for (const receipt of await unlinkedReceipts()) {
    if (await autoLinkReceipt(receipt.id, null)) linked += 1;
  }
  return linked;
}

/**
 * Undoes a link: these are two purchases. The receipt keeps its own actual; a
 * charge that kept its coding stays coded, any other goes back to the inbox.
 * The pair is remembered so a later sync never links it again.
 */
export async function unlinkReceipt(transactionId: string): Promise<void> {
  const prior = await prisma.plaidTransactionReview.findFirst({ where: { transactionId, disposition: "receipt" } });
  if (!prior) throw new PlaidFinanceError("That charge is not linked to a receipt.", 404);
  const coded = Boolean(prior.actualizationEntryId);
  const dismissed = prior.reimbursableExpenseId && !prior.dismissedReceiptIds.includes(prior.reimbursableExpenseId)
    ? [...prior.dismissedReceiptIds, prior.reimbursableExpenseId]
    : prior.dismissedReceiptIds;
  const fields = {
    disposition: coded ? "coded" : null,
    projectId: coded ? prior.projectId : null,
    budgetLineItemId: coded ? prior.budgetLineItemId : null,
    actualizationEntryId: coded ? prior.actualizationEntryId : null,
    reimbursableExpenseId: null,
    dismissedReceiptIds: dismissed,
    codedByUserId: coded ? prior.codedByUserId : null,
    codedAt: coded ? prior.codedAt : null,
  };
  await upsertReview(transactionId, fields, fields);
}

export type MissingReceipt = {
  transactionId: string;
  date: string;
  amountCents: number;
  description: string;
  /** Plaid's category, for guessing the budget line (budgetLineForBankCategory). */
  bankCategory: string | null;
  /** The budget line the charge was coded to, if it was. */
  budgetLineItemId: string | null;
  /** coded: on this project's books with no receipt; shoot: dated inside its prep or shoot and still unsorted. */
  why: "coded" | "shoot";
};

/**
 * Card charges on a project that have no receipt: the ones coded to it, and
 * the unsorted ones dated inside its prep and shoot. Wrap needs a receipt for
 * each, and the producer is the one holding them.
 */
export async function listMissingReceipts(projectId: string): Promise<{ rows: MissingReceipt[]; totalCents: number }> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: { id: true, name: true, startDate: true, endDate: true },
  });
  if (!project) return { rows: [], totalCents: 0 };
  // The whole job, not the inbox's trailing window: a long job, or one
  // wrapped months after a charge, would otherwise drop its oldest charges and
  // read as having every receipt. Charges already on this job are read by id
  // wherever they fall; unsorted ones can only be the job's inside its dates,
  // so the date scan starts at its prep and never runs back through the
  // workspace's whole bank history.
  const onThisJob = await prisma.plaidTransactionReview.findMany({
    where: { projectId: project.id },
    select: { transactionId: true },
  });
  const from = project.startDate ? new Date(project.startDate.getTime() - PREP_DAYS * DAY_MS) : since();
  const charges = await openCharges(from, new Date(Date.now() + DAY_MS), {
    alsoTransactionIds: onThisJob.map((r) => r.transactionId),
  });
  const inWindow = (date: Date) =>
    suggestProjectsForDate(date, [project]).some((s) => s.projectId === project.id);
  const rows: MissingReceipt[] = [];
  for (const c of charges) {
    const review = c.review;
    const coded = review?.disposition === "coded" && review.projectId === project.id;
    // A note saying why there is no receipt settles it.
    if (coded && review?.noReceiptNote) continue;
    // openCharges drops charges with a live receipt, so a "receipt" left here lost its receipt.
    const unsorted = !review?.disposition || review.disposition === "receipt";
    const shoot = unsorted && inWindow(c.date);
    if (!coded && !shoot) continue;
    rows.push({
      transactionId: c.transactionId,
      date: dateKey(c.date),
      amountCents: c.amountCents,
      description: describe(c),
      bankCategory: c.category,
      budgetLineItemId: coded ? review?.budgetLineItemId ?? null : null,
      why: coded ? "coded" : "shoot",
    });
  }
  return { rows, totalCents: rows.reduce((sum, row) => sum + row.amountCents, 0) };
}

// ---------------------------------------------------------------------------
// Merchant rules and alert settings (workspace admins)
// ---------------------------------------------------------------------------

export async function listMerchantRules() {
  return prisma.plaidMerchantRule.findMany({
    orderBy: { merchantLabel: "asc" },
    select: { id: true, merchantKey: true, merchantLabel: true, category: true, markPersonal: true },
  });
}

export async function saveMerchantRule(input: { merchant: string; category: string | null; markPersonal: boolean }) {
  const { tenantId } = requireTenant();
  const key = merchantKey(input.merchant);
  if (!key) throw new PlaidFinanceError("Name the merchant the rule is for.", 400);
  if (!input.markPersonal && !input.category) throw new PlaidFinanceError("Pick a budget category, or mark the merchant personal.", 400);
  const fields = {
    merchantLabel: input.merchant.trim().slice(0, 120),
    category: input.markPersonal ? null : input.category,
    markPersonal: input.markPersonal,
  };
  return prisma.plaidMerchantRule.upsert({
    where: { tenantId_merchantKey: { tenantId, merchantKey: key } },
    create: { tenantId, merchantKey: key, ...fields },
    update: fields,
    select: { id: true, merchantKey: true, merchantLabel: true, category: true, markPersonal: true },
  });
}

export async function deleteMerchantRule(id: string): Promise<boolean> {
  const removed = await prisma.plaidMerchantRule.deleteMany({ where: { id } });
  return removed.count > 0;
}

export type BankAlertSettings = { lowBalanceThresholdCents: number | null; largeDepositThresholdCents: number | null };

export async function getBankAlertSettings(): Promise<BankAlertSettings> {
  const row = await prisma.plaidFinanceSettings.findFirst({
    select: { lowBalanceThresholdCents: true, largeDepositThresholdCents: true },
  });
  return { lowBalanceThresholdCents: row?.lowBalanceThresholdCents ?? null, largeDepositThresholdCents: row?.largeDepositThresholdCents ?? null };
}

export async function saveBankAlertSettings(input: BankAlertSettings): Promise<BankAlertSettings> {
  const { tenantId } = requireTenant();
  const fields = {
    lowBalanceThresholdCents: input.lowBalanceThresholdCents,
    largeDepositThresholdCents: input.largeDepositThresholdCents,
    // A new level starts a new watch: the next sync decides afresh.
    lowBalanceAlertedAt: null,
  };
  await prisma.plaidFinanceSettings.upsert({ where: { tenantId }, create: { tenantId, ...fields }, update: fields });
  return getBankAlertSettings();
}

// ---------------------------------------------------------------------------
// 4. Cash position and outlook
// ---------------------------------------------------------------------------

export type BankCashPosition = {
  connected: boolean;
  lastSyncedAt: string | null;
  accounts: { name: string; mask: string | null; institution: string | null; type: string | null; cashCents: number; counted: boolean }[];
  needsAttention: { itemId: string; institutionName: string | null; status: string; error: string | null }[];
  availableCents: number;
  lowBalanceThresholdCents: number | null;
  belowThreshold: boolean;
  outlook: CashOutlook;
};

async function receivables(): Promise<OutlookItem[]> {
  const invoices = await prisma.clientInvoice.findMany({
    where: { status: { in: ["sent", "overdue"] } },
    select: {
      id: true,
      number: true,
      projectId: true,
      totalCents: true,
      dueAt: true,
      project: { select: { name: true } },
      payments: { select: { id: true, kind: true, amountCents: true, receivedAt: true, reversalOfPaymentId: true } },
    },
  });
  return invoices
    .filter((invoice) => !isExampleProject(invoice.projectId))
    .map((invoice) => ({
      kind: "client_invoice" as const,
      id: invoice.id,
      label: `Invoice ${invoice.number}, ${invoice.project.name}`,
      cents: summarizeInvoicePayments(invoice.totalCents, invoice.payments).balanceCents,
      dueAt: invoice.dueAt,
    }))
    .filter((item) => item.cents > 0);
}

async function payables(): Promise<OutlookItem[]> {
  const crew = (await openCrewBills())
    .filter((bill) => !bill.document.projectId || !isExampleProject(bill.document.projectId))
    .map((bill) => ({
      kind: "crew_bill" as const,
      id: bill.id,
      label: `Crew bill, ${bill.crewMember.name}${bill.document.project ? `, ${bill.document.project.name}` : ""}`,
      cents: bill.amountCents,
      dueAt: null,
    }));
  const vendor = await prisma.vendorInvoice.findMany({
    select: {
      id: true,
      invoiceNumber: true,
      amountCents: true,
      dueDate: true,
      purchaseOrder: { select: { projectId: true, commitment: { select: { vendor: { select: { name: true } } } } } },
      paymentStatuses: { select: { state: true }, orderBy: { updatedAt: "desc" }, take: 1 },
    },
  });
  const vendorItems = vendor
    .filter((v) => v.paymentStatuses[0]?.state !== "paid" && !isExampleProject(v.purchaseOrder.projectId))
    .map((v) => ({
      kind: "vendor_invoice" as const,
      id: v.id,
      label: `Vendor bill ${v.invoiceNumber}${v.purchaseOrder.commitment.vendor.name ? `, ${v.purchaseOrder.commitment.vendor.name}` : ""}`,
      cents: v.amountCents,
      dueAt: v.dueDate,
    }));
  return [...crew, ...vendorItems];
}

export async function loadBankCashPosition(today = new Date()): Promise<BankCashPosition> {
  const [items, settings] = await Promise.all([
    prisma.plaidItem.findMany({
      select: {
        itemId: true,
        institutionName: true,
        status: true,
        error: true,
        lastSyncedAt: true,
        accounts: {
          orderBy: { name: "asc" },
          select: { name: true, mask: true, type: true, availableBalance: true, currentBalance: true },
        },
      },
    }),
    getBankAlertSettings(),
  ]);
  const accounts = items.flatMap((item) =>
    item.accounts.map((a) => ({
      name: a.name,
      mask: a.mask,
      institution: item.institutionName,
      type: a.type,
      counted: countsAsCash(a.type),
      cashCents: accountCashCents({
        availableBalance: a.availableBalance?.toNumber() ?? null,
        currentBalance: a.currentBalance?.toNumber() ?? null,
      }),
    })),
  );
  const availableCents = accounts.filter((a) => a.counted).reduce((sum, a) => sum + a.cashCents, 0);
  const synced = items.map((i) => i.lastSyncedAt).filter((d): d is Date => Boolean(d)).sort((a, b) => b.getTime() - a.getTime());
  const [incoming, outgoing] = items.length ? await Promise.all([receivables(), payables()]) : [[], []];
  return {
    connected: items.length > 0,
    lastSyncedAt: synced[0]?.toISOString() ?? null,
    accounts,
    needsAttention: items
      .filter((i) => i.status !== "active")
      .map((i) => ({ itemId: i.itemId, institutionName: i.institutionName, status: i.status, error: i.error })),
    availableCents,
    lowBalanceThresholdCents: settings.lowBalanceThresholdCents,
    belowThreshold: settings.lowBalanceThresholdCents !== null && items.length > 0 && availableCents < settings.lowBalanceThresholdCents,
    outlook: computeCashOutlook({ availableCents, receivables: incoming, payables: outgoing, today }),
  };
}

// ---------------------------------------------------------------------------
// 5. A project's bank activity
// ---------------------------------------------------------------------------

export type ProjectBankActivity = {
  /** Card charges on this project that are linked to their receipt. */
  withReceipt: number;
  /** Whether On set can take this project's receipts (it lists open jobs only, lib/on-set.ts). */
  onSet: boolean;
  coded: {
    transactionId: string;
    date: string;
    amountCents: number;
    description: string;
    budgetLine: string | null;
    /** Why it has no receipt, when someone said (recordNoReceipt). */
    noReceiptNote: string | null;
  }[];
  deposits: { transactionId: string; date: string; amountCents: number; description: string; invoiceId: string; invoiceNumber: string; recorded: boolean }[];
};

export async function projectBankActivity(projectId: string): Promise<ProjectBankActivity> {
  const reviews = await prisma.plaidTransactionReview.findMany({
    where: { projectId, disposition: "coded" },
    select: { transactionId: true, budgetLineItemId: true, noReceiptNote: true },
  });
  const invoices = await prisma.clientInvoice.findMany({ where: { projectId }, select: { id: true, number: true } });
  const active = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null, status: { in: ON_SET_PROJECT_STATUSES } },
    select: { id: true },
  });
  const invoiceNumber = new Map(invoices.map((i) => [i.id, i.number]));
  const [codedTx, depositTx, lines] = await Promise.all([
    reviews.length
      ? prisma.plaidTransaction.findMany({
          where: { transactionId: { in: reviews.map((r) => r.transactionId) }, removedAt: null },
          orderBy: { date: "desc" },
          select: { transactionId: true, date: true, amount: true, name: true, merchantName: true },
        })
      : [],
    invoices.length
      ? prisma.plaidTransaction.findMany({
          where: { matchedClientInvoiceId: { in: invoices.map((i) => i.id) }, removedAt: null },
          orderBy: { date: "desc" },
          select: { transactionId: true, date: true, amount: true, name: true, merchantName: true, matchedClientInvoiceId: true },
        })
      : [],
    prisma.budgetLineItem.findMany({
      where: { id: { in: reviews.map((r) => r.budgetLineItemId).filter((id): id is string => Boolean(id)) } },
      select: { id: true, description: true },
    }),
  ]);
  const lineLabel = new Map(lines.map((l) => [l.id, l.description]));
  const lineFor = new Map(reviews.map((r) => [r.transactionId, r.budgetLineItemId ? lineLabel.get(r.budgetLineItemId) ?? null : null]));
  const noteFor = new Map(reviews.map((r) => [r.transactionId, r.noReceiptNote]));
  const recorded = await reviewsFor(depositTx.map((t) => t.transactionId));
  const receiptLinks = await prisma.plaidTransactionReview.findMany({
    where: { projectId, disposition: "receipt" },
    select: { reimbursableExpenseId: true },
  });
  const liveReceipts = await liveReceiptIds(receiptLinks.map((l) => l.reimbursableExpenseId));
  const linkedHere = await takenReceiptIds([...liveReceipts]);
  return {
    withReceipt: linkedHere.size,
    onSet: Boolean(active),
    coded: codedTx.map((t) => ({
      transactionId: t.transactionId,
      date: dateKey(t.date),
      amountCents: outflowCents(t.amount.toNumber()) ?? 0,
      description: describe(t),
      budgetLine: lineFor.get(t.transactionId) ?? null,
      noReceiptNote: noteFor.get(t.transactionId) ?? null,
    })),
    deposits: depositTx.map((t) => ({
      transactionId: t.transactionId,
      date: dateKey(t.date),
      amountCents: Math.round(-t.amount.toNumber() * 100),
      description: describe(t),
      invoiceId: t.matchedClientInvoiceId as string,
      invoiceNumber: invoiceNumber.get(t.matchedClientInvoiceId as string) ?? "",
      recorded: Boolean(recorded.get(t.transactionId)?.recordedClientPaymentId),
    })),
  };
}

// ---------------------------------------------------------------------------
// Read-only views for the MCP tools
// ---------------------------------------------------------------------------

export async function recentBankTransactions(input: { limit: number; direction?: "in" | "out" }) {
  const rows = await prisma.plaidTransaction.findMany({
    where: {
      removedAt: null,
      ...(input.direction === "in" ? { amount: { lt: 0 } } : input.direction === "out" ? { amount: { gt: 0 } } : {}),
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: input.limit,
    select: {
      transactionId: true,
      date: true,
      amount: true,
      name: true,
      merchantName: true,
      pending: true,
      category: true,
      matchedClientInvoiceId: true,
      account: { select: { name: true, mask: true } },
    },
  });
  const reviews = await reviewsFor(rows.map((r) => r.transactionId));
  return rows.map((t) => {
    const cents = Math.round(t.amount.toNumber() * 100);
    const review = reviews.get(t.transactionId);
    return {
      transactionId: t.transactionId,
      date: dateKey(t.date),
      direction: cents < 0 ? ("in" as const) : ("out" as const),
      amountCents: Math.abs(cents),
      description: describe(t),
      pending: t.pending,
      bankCategory: t.category,
      account: t.account ? `${t.account.name}${t.account.mask ? ` (${t.account.mask})` : ""}` : null,
      matchedClientInvoiceId: t.matchedClientInvoiceId,
      codedProjectId: review?.disposition === "coded" ? review.projectId : null,
      disposition: review?.disposition ?? null,
    };
  });
}

/** The JSON answer a bank-money route gives for a thrown error. */
export function bankMoneyErrorResponse(error: unknown, route: string, fallback: string): Response {
  if (error instanceof PlaidFinanceError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof ClientInvoicePaymentError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.httpStatus });
  }
  logError({ route }, error);
  return Response.json({ error: fallback }, { status: 500 });
}
