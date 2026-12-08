import type { Prisma } from "@prisma/client";

import { prisma } from "./prisma";

/**
 * The header numbers on the three vendor pages: purchase orders, commitments
 * and vendor invoices.
 *
 * Each page reads its numbers twice, once with EXCLUDE_EXAMPLE_PROJECT_WHERE
 * for the big number and once with ONLY_EXAMPLE_PROJECT_WHERE for the
 * "+N example" line under it (exampleTileNote in lib/example-project.ts). One
 * reader per page means the line cannot count a different window, status or
 * due date than the number above it, and it lets the seeded-workspace test
 * check that the two sides add up to every row.
 */

const MS_PER_DAY = 86_400_000;

/** Whole days until `date`, rounded up; negative once it has passed. */
function daysUntil(date: Date | null): number | null {
  if (!date) return null;
  return Math.ceil((date.getTime() - Date.now()) / MS_PER_DAY);
}

export interface PoTileNumbers {
  open: number;
  over: number;
  authorizedCents: number;
  invoicedCents: number;
}

/**
 * The four numbers in the header, each read over every purchase order the
 * workspace has rather than over the table's window. They used to be summed
 * from the same hundred rows that fill the table, so a workspace past that
 * many understated its authorized spend, understated what had been invoiced
 * against it, and, worst of the four, reported "Over: 0" while an
 * over-invoiced PO sat outside the window. A warning light wired to the newest
 * hundred rows is not a warning light.
 *
 * The page reads them twice: once for the producer's own jobs, which is the
 * number, and once for the example jobs, which is the "+N example" line under
 * it. Both come from this one function, so the line cannot count a different
 * window or status than the number above it.
 */
export async function readPoTiles(examples: Prisma.ProjectWhereInput): Promise<PoTileNumbers> {
  const project: Prisma.ProjectWhereInput = { AND: [{ deletedAt: null }, examples] };
  const [authorized, invoiced, open, coverage] = await Promise.all([
    prisma.purchaseOrder.aggregate({ _sum: { amountCents: true }, where: { project } }),
    prisma.vendorInvoice.aggregate({
      _sum: { amountCents: true },
      where: { purchaseOrder: { project } },
    }),
    prisma.purchaseOrder.count({
      where: { project, status: { in: ["issued", "partially_invoiced"] } },
    }),
    // Over-authorization is a comparison, not a column, so it needs rows. Two
    // integers each, which is what keeps this read narrow enough to run over
    // the whole table.
    prisma.purchaseOrder.findMany({
      where: { project },
      select: { amountCents: true, invoices: { select: { amountCents: true } } },
    }),
  ]);
  return {
    open,
    over: coverage.filter(
      (row) =>
        row.invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0) >
        row.amountCents,
    ).length,
    authorizedCents: authorized._sum.amountCents ?? 0,
    invoicedCents: invoiced._sum.amountCents ?? 0,
  };
}

export interface CommitmentTileNumbers {
  live: number;
  needsPo: number;
  committedCents: number;
}

/**
 * The three header numbers, each read over every commitment rather than over
 * the lists' window. They used to be derived from the same hundred rows that
 * fill the lists, so a workspace past that many understated what it had
 * committed and, worse, reported "Needs PO: 0" while an unauthorized booking
 * sat outside the window. A warning light wired to the newest hundred rows is
 * not a warning light.
 *
 * The page reads them twice: once for the producer's own jobs, which is the
 * number, and once for the example jobs, which is the "+N example" line under
 * it. Both come from this one function, so the line cannot count a different
 * status than the number above it.
 */
export async function readCommitmentTiles(
  examples: Prisma.ProjectWhereInput,
): Promise<CommitmentTileNumbers> {
  const project: Prisma.ProjectWhereInput = { AND: [{ deletedAt: null }, examples] };
  const [live, needsPo, committed] = await Promise.all([
    prisma.vendorCommitment.count({
      where: { project, status: { in: ["booked", "active"] } },
    }),
    prisma.vendorCommitment.count({
      where: {
        project,
        status: { not: "cancelled" },
        // No PO at all, which is what the list below means by needs one.
        purchaseOrders: { none: {} },
      },
    }),
    prisma.vendorCommitment.aggregate({ _sum: { rateCents: true }, where: { project } }),
  ]);
  return { live, needsPo, committedCents: committed._sum.rateCents ?? 0 };
}

export interface InvoiceTileNumbers {
  unpaid: number;
  overdue: number;
  ready: number;
  owedCents: number;
}

/**
 * The four header numbers, read over every vendor invoice rather than over the
 * lists' window. They used to be derived from the same hundred rows that fill
 * the lists, so a workspace past that many understated its exposure and could
 * report "Overdue: 0" while an invoice went unpaid past its due date outside
 * the window. Paid state is the latest status row rather than a column, so
 * this needs rows; two integers, a date and one enum each is what keeps the
 * read narrow enough to run over the whole table.
 *
 * The page reads them twice: once for the producer's own jobs, which is the
 * number, and once for the example jobs, which is the "+N example" line under
 * it. Both come from this one function, so the line cannot count a different
 * payment state or due date than the number above it.
 */
export async function readInvoiceTiles(
  examples: Prisma.ProjectWhereInput,
): Promise<InvoiceTileNumbers> {
  const rows = await prisma.vendorInvoice.findMany({
    where: {
      purchaseOrder: { project: { AND: [{ deletedAt: null }, examples] } },
    },
    select: {
      amountCents: true,
      dueDate: true,
      paymentStatuses: {
        orderBy: { updatedAt: "desc" },
        take: 1,
        select: { state: true },
      },
    },
  });
  const unpaid = rows.filter((invoice) => invoice.paymentStatuses[0]?.state !== "paid");
  return {
    unpaid: unpaid.length,
    overdue: unpaid.filter((invoice) => {
      const days = daysUntil(invoice.dueDate);
      return days !== null && days < 0;
    }).length,
    ready: unpaid.filter((invoice) => invoice.paymentStatuses[0]?.state === "scheduled").length,
    owedCents: unpaid.reduce((sum, invoice) => sum + invoice.amountCents, 0),
  };
}
