import { prisma } from "@/lib/prisma";
import { resolveCrewInvoiceCents } from "@/lib/crew-invoice-amount";
import { isSyntheticMoneyProject } from "@/lib/example-project";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface APBucket {
  label: string;
  count: number;
  totalCents: number;
}

export interface APRow {
  id: string;
  kind: "vendor" | "crew";
  number: string;
  vendorOrCrewName: string | null;
  projectTitle: string | null;
  status: string;
  amountCents: number;
  dueDate: string | null;
  daysPastDue: number;
  /**
   * False when the row's amount could not be read from its source. The row
   * still ships (with amountCents 0) so a producer sees that something is
   * owed but unreadable, instead of the row vanishing from the report.
   */
  amountResolved: boolean;
}

export interface APReport {
  computedAt: string;
  rows: APRow[];
  totalCents: number;
  buckets: APBucket[];
  totalUnpaidVendor: number;
  totalUnpaidCrew: number;
  /** Count of rows in `rows` whose amount could not be read. */
  unreadableAmountCount: number;
}

export async function computeAP(): Promise<APReport> {
  const now = new Date();
  const [vendorInvoices, crewInvoices] = await Promise.all([
    prisma.vendorInvoice.findMany({
      where: {
        OR: [
          { paymentStatuses: { none: {} } },
          { paymentStatuses: { some: { state: { not: "paid" } } } },
        ],
      },
      select: {
        id: true,
        invoiceNumber: true,
        amountCents: true,
        dueDate: true,
        vendor: { select: { name: true } },
        purchaseOrder: {
          select: { project: { select: { id: true, name: true, isExample: true } } },
        },
        paymentStatuses: {
          orderBy: { updatedAt: "desc" },
          take: 1,
          select: { state: true },
        },
      },
    }),
    prisma.crewInvoice.findMany({
      where: {
        status: { not: "PAID" },
        document: { status: { not: "CANCELLED" } },
      },
      select: {
        id: true,
        status: true,
        crewMember: { select: { name: true } },
        document: {
          select: {
            formData: true,
            project: { select: { id: true, name: true, isExample: true } },
          },
        },
      },
    }),
  ]);

  // Example-fixture projects are training data, not payables (see
  // lib/example-project.ts). They must not appear in what the business owes.
  const rows: APRow[] = vendorInvoices
    .filter((invoice) => {
      const project = invoice.purchaseOrder?.project;
      return !project || !isSyntheticMoneyProject(project);
    })
    .map((invoice) => {
      const daysPastDue = invoice.dueDate
        ? Math.max(
            Math.floor(
              (now.getTime() - invoice.dueDate.getTime()) / MS_PER_DAY,
            ),
            0,
          )
        : 0;
      return {
        id: invoice.id,
        kind: "vendor" as const,
        number: invoice.invoiceNumber,
        vendorOrCrewName: invoice.vendor?.name ?? null,
        projectTitle: invoice.purchaseOrder?.project?.name ?? null,
        status: invoice.paymentStatuses[0]?.state ?? "pending",
        amountCents: invoice.amountCents,
        dueDate: invoice.dueDate?.toISOString().slice(0, 10) ?? null,
        daysPastDue,
        amountResolved: true,
      };
    });

  for (const invoice of crewInvoices) {
    const project = invoice.document?.project ?? null;
    if (project && isSyntheticMoneyProject(project)) continue;
    // The crew amount lives in the linked Document.formData JSON, so a
    // template field rename silently changes the shape.
    // lib/crew-invoice-amount.ts is the one reader that knows it; this surface
    // shares that rather than keeping a second, weaker key cascade (donor
    // commit 480206e5).
    const amount = resolveCrewInvoiceCents(invoice.document?.formData ?? null);
    // Skip only rows we understand and that are genuinely zero. A row whose
    // amount could not be read stays in the report with amountResolved:false
    // so it surfaces as a problem, rather than money quietly leaving a total.
    if (amount.resolved && amount.cents <= 0) continue;
    rows.push({
      id: invoice.id,
      kind: "crew",
      number: invoice.id.slice(-8),
      vendorOrCrewName: invoice.crewMember?.name ?? null,
      projectTitle: invoice.document?.project?.name ?? null,
      status: invoice.status,
      amountCents: amount.cents,
      dueDate: null,
      daysPastDue: 0,
      amountResolved: amount.resolved,
    });
  }

  rows.sort((a, b) => b.daysPastDue - a.daysPastDue);
  const totalCents = rows.reduce((sum, row) => sum + row.amountCents, 0);
  const totalUnpaidVendor = rows
    .filter((row) => row.kind === "vendor")
    .reduce((sum, row) => sum + row.amountCents, 0);
  const totalUnpaidCrew = rows
    .filter((row) => row.kind === "crew")
    .reduce((sum, row) => sum + row.amountCents, 0);
  const buckets: APBucket[] = [
    { label: "Current (0-30)", count: 0, totalCents: 0 },
    { label: "31-60", count: 0, totalCents: 0 },
    { label: "61-90", count: 0, totalCents: 0 },
    { label: "90+", count: 0, totalCents: 0 },
  ];
  for (const row of rows) {
    const bucket =
      row.daysPastDue <= 30
        ? buckets[0]
        : row.daysPastDue <= 60
          ? buckets[1]
          : row.daysPastDue <= 90
            ? buckets[2]
            : buckets[3];
    bucket.count += 1;
    bucket.totalCents += row.amountCents;
  }
  return {
    computedAt: now.toISOString(),
    rows,
    totalCents,
    buckets,
    totalUnpaidVendor,
    totalUnpaidCrew,
    unreadableAmountCount: rows.filter((row) => !row.amountResolved).length,
  };
}
