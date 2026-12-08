import { prisma } from "@/lib/prisma";
import { resolveCrewInvoiceCents } from "@/lib/crew-invoice-amount";

/**
 * Check each crew invoice on a job against that crew line's approved
 * timecards. Display only: actual costs still come from crew invoices exactly
 * as before, so this can flag overbilling without changing any total.
 */

/** Differences under a dollar are rounding, not a mismatch. */
export const INVOICE_TIMECARD_TOLERANCE_CENTS = 100;

export type InvoiceTimecardVerdict =
  | "match"
  | "over"
  | "under"
  | "no_approved_timecards"
  | "unreadable_invoice";

export type InvoiceTimecardCheck = {
  invoiceId: string;
  projectCrewId: string;
  crewName: string;
  /** Invoice total less any reimbursements, which timecards never carry. */
  invoiceCents: number | null;
  approvedCents: number;
  approvedDays: number;
  pendingDays: number;
  differenceCents: number | null;
  verdict: InvoiceTimecardVerdict;
};

function reimbursementCents(formData: unknown): number {
  if (!formData || typeof formData !== "object" || Array.isArray(formData)) return 0;
  const raw = (formData as Record<string, unknown>).reimbursements;
  const value =
    typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.replace(/[$,]/g, "").trim()) : NaN;
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
}

export function compareInvoiceToTimecards(args: {
  formData: unknown;
  timecards: { totalCents: number; approvedAt: Date | null }[];
}): Pick<
  InvoiceTimecardCheck,
  "invoiceCents" | "approvedCents" | "approvedDays" | "pendingDays" | "differenceCents" | "verdict"
> {
  const approved = args.timecards.filter((t) => t.approvedAt);
  const approvedCents = approved.reduce((sum, t) => sum + t.totalCents, 0);
  const approvedDays = approved.length;
  const pendingDays = args.timecards.length - approvedDays;
  const amount = resolveCrewInvoiceCents(args.formData);
  if (!amount.resolved) {
    return { invoiceCents: null, approvedCents, approvedDays, pendingDays, differenceCents: null, verdict: "unreadable_invoice" };
  }
  const invoiceCents = Math.max(0, amount.cents - reimbursementCents(args.formData));
  if (approvedDays === 0) {
    return { invoiceCents, approvedCents, approvedDays, pendingDays, differenceCents: null, verdict: "no_approved_timecards" };
  }
  const differenceCents = invoiceCents - approvedCents;
  const verdict: InvoiceTimecardVerdict =
    Math.abs(differenceCents) < INVOICE_TIMECARD_TOLERANCE_CENTS ? "match" : differenceCents > 0 ? "over" : "under";
  return { invoiceCents, approvedCents, approvedDays, pendingDays, differenceCents, verdict };
}

/** Every crew invoice on the job tied to a crew line that has timecards. */
export async function listInvoiceTimecardChecks(projectId: string): Promise<InvoiceTimecardCheck[]> {
  const invoices = await prisma.crewInvoice.findMany({
    where: { document: { projectId, projectCrewId: { not: null } } },
    select: {
      id: true,
      createdAt: true,
      document: {
        select: {
          formData: true,
          projectCrew: {
            select: {
              id: true,
              name: true,
              timecards: { select: { totalCents: true, approvedAt: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  const out: InvoiceTimecardCheck[] = [];
  for (const invoice of invoices) {
    const line = invoice.document.projectCrew;
    if (!line || line.timecards.length === 0) continue;
    out.push({
      invoiceId: invoice.id,
      projectCrewId: line.id,
      crewName: line.name,
      ...compareInvoiceToTimecards({ formData: invoice.document.formData, timecards: line.timecards }),
    });
  }
  return out;
}
