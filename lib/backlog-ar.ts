import { prisma } from "@/lib/prisma";
import type { ClientInvoiceStatus } from "@prisma/client";
import {
  EXCLUDE_EXAMPLE_PROJECT_WHERE,
  isSyntheticMoneyProject,
} from "@/lib/example-project";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "@/lib/project-phase";
import {
  dateKeyInTimeZone,
  summarizeInvoicePayments,
} from "@/lib/client-invoice-payment";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysBetweenDateKeys(earlier: string, later: string): number {
  const [earlierYear, earlierMonth, earlierDay] = earlier.split("-").map(Number);
  const [laterYear, laterMonth, laterDay] = later.split("-").map(Number);
  return Math.max(
    Math.floor(
      (Date.UTC(laterYear, laterMonth - 1, laterDay) -
        Date.UTC(earlierYear, earlierMonth - 1, earlierDay)) /
        MS_PER_DAY,
    ),
    0,
  );
}

export interface BacklogRow {
  projectId: string;
  title: string;
  clientName: string | null;
  contractedBaseCents: number;
  invoicedCents: number;
  paidCents: number;
  remainingCents: number;
}
export interface ARBucket {
  label: string;
  count: number;
  totalCents: number;
}
export interface ARRow {
  invoiceId: string;
  number: string;
  projectTitle: string | null;
  contactName: string | null;
  status: ClientInvoiceStatus;
  invoiceTotalCents: number;
  receivedCents: number;
  balanceCents: number;
  /** Compatibility alias used by existing report components; equals balance. */
  totalCents: number;
  dueAt: string | null;
  daysPastDue: number;
}
export interface BacklogAndARReport {
  computedAt: string;
  backlogRows: BacklogRow[];
  totalBacklogCents: number;
  arRows: ARRow[];
  totalARCents: number;
  buckets: ARBucket[];
}

export async function computeBacklogAndAR(): Promise<BacklogAndARReport> {
  const now = new Date();
  const [projects, config] = await Promise.all([
    prisma.project.findMany({
    // Open jobs only. A job finished through Close project has nothing left
    // to bill, even when its invoices fell short of the contracted base, so
    // it stays out of backlog. What it is still owed is AR, read below. The
    // phase picker on the project page can also set phase "closed" without
    // stamping deletedAt, so closed phase is excluded here too. Phase is
    // nullable, and Prisma's `phase: { not: "closed" }` compiles to SQL
    // `phase <> 'closed'`, which drops NULL rows, so the OR below keeps
    // phase-less projects explicitly.
    where: {
      deletedAt: null,
      OR: [{ phase: null }, { phase: { not: "closed" } }],
      ...EXCLUDE_EXAMPLE_PROJECT_WHERE,
    },
    select: {
      id: true,
      name: true,
      isExample: true,
      clientName: true,
      client: { select: { name: true } },
      productionBudgets: {
        take: 1,
        select: { contractedBaseCents: true },
      },
      clientInvoices: {
        where: { status: { notIn: ["void"] } },
        select: {
          status: true,
          subtotalCents: true,
          totalCents: true,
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
      },
    },
    }),
    prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
  ]);
  const timeZone = config?.ianaTimezone || "UTC";
  const backlogRows: BacklogRow[] = [];
  for (const project of projects) {
    if (isSyntheticMoneyProject(project)) continue;
    const base = project.productionBudgets[0]?.contractedBaseCents ?? 0;
    if (base <= 0) continue;
    const invoicedCents = project.clientInvoices
      .filter((invoice) => invoice.status !== "draft")
      .reduce((sum, invoice) => sum + invoice.subtotalCents, 0);
    const paidCents = project.clientInvoices
      .filter((invoice) => invoice.status !== "draft")
      .reduce(
        (sum, invoice) =>
          sum +
          summarizeInvoicePayments(invoice.totalCents, invoice.payments)
            .receivedCents,
        0,
      );
    const remainingCents = base - invoicedCents;
    if (remainingCents <= 0) continue;
    backlogRows.push({
      projectId: project.id,
      title: project.name,
      clientName: project.clientName ?? project.client.name,
      contractedBaseCents: base,
      invoicedCents,
      paidCents,
      remainingCents,
    });
  }
  backlogRows.sort((a, b) => b.remainingCents - a.remainingCents);
  const totalBacklogCents = backlogRows.reduce(
    (sum, row) => sum + row.remainingCents,
    0,
  );

  // Example-fixture receivables are not owed by anyone. Same rule as backlog:
  // exclude on Project.isExample in the query, then re-check the rows in hand
  // so a row that arrived through a relation the filter did not cover cannot
  // slip past. A closed job still owes its unpaid invoices, and a project
  // moved to Deleted does not count, the same rule as the Outstanding tile
  // (compileAgingSnapshot).
  const arInvoices = (
    await prisma.clientInvoice.findMany({
      where: {
        status: { notIn: ["draft", "void"] },
        project: {
          ...OPEN_OR_CLOSED_PROJECT_WHERE,
          ...EXCLUDE_EXAMPLE_PROJECT_WHERE,
        },
      },
      select: {
        id: true,
        number: true,
        status: true,
        totalCents: true,
        dueAt: true,
        payments: {
          select: {
            id: true,
            kind: true,
            amountCents: true,
            receivedAt: true,
            reversalOfPaymentId: true,
          },
        },
        project: { select: { id: true, name: true, isExample: true } },
        contactId: true,
      },
      orderBy: { dueAt: "asc" },
    })
  ).filter((invoice) => {
    if (invoice.project && isSyntheticMoneyProject(invoice.project)) return false;
    return summarizeInvoicePayments(invoice.totalCents, invoice.payments).balanceCents > 0;
  });
  const contacts = await prisma.contact.findMany({
    where: { id: { in: arInvoices.map((invoice) => invoice.contactId) } },
    select: { id: true, name: true, company: true },
  });
  const contactsById = new Map(
    contacts.map((contact) => [contact.id, contact]),
  );
  const todayKey = dateKeyInTimeZone(now, timeZone);
  const arRows: ARRow[] = arInvoices.map((invoice) => {
    const payment = summarizeInvoicePayments(invoice.totalCents, invoice.payments);
    const dueAt = invoice.dueAt
      ? dateKeyInTimeZone(invoice.dueAt, timeZone)
      : null;
    return {
      invoiceId: invoice.id,
      number: invoice.number,
      projectTitle: invoice.project?.name ?? null,
      contactName:
        contactsById.get(invoice.contactId)?.company ??
        contactsById.get(invoice.contactId)?.name ??
        null,
      status: dueAt && dueAt < todayKey ? "overdue" : "sent",
      invoiceTotalCents: invoice.totalCents,
      receivedCents: payment.receivedCents,
      balanceCents: payment.balanceCents,
      totalCents: payment.balanceCents,
      dueAt,
      daysPastDue: dueAt ? daysBetweenDateKeys(dueAt, todayKey) : 0,
    };
  });
  const totalARCents = arRows.reduce((sum, row) => sum + row.totalCents, 0);
  const buckets: ARBucket[] = [
    { label: "Current (0-30)", count: 0, totalCents: 0 },
    { label: "31-60", count: 0, totalCents: 0 },
    { label: "61-90", count: 0, totalCents: 0 },
    { label: "90+", count: 0, totalCents: 0 },
  ];
  for (const row of arRows) {
    const bucket =
      row.daysPastDue <= 30
        ? buckets[0]
        : row.daysPastDue <= 60
          ? buckets[1]
          : row.daysPastDue <= 90
            ? buckets[2]
            : buckets[3];
    bucket.count += 1;
    bucket.totalCents += row.totalCents;
  }
  return {
    computedAt: now.toISOString(),
    backlogRows,
    totalBacklogCents,
    arRows,
    totalARCents,
    buckets,
  };
}
