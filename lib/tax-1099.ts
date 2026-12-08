import { prisma } from "@/lib/prisma";
import type { TaxClassification } from "@prisma/client";
import { resolveCrewInvoiceCents } from "@/lib/crew-invoice-amount";
import { isCorporateClassification, taxClassificationLabel } from "@/lib/tax-classification";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";

/**
 * Year-end 1099-NEC prep: who this workspace paid in a calendar year, how much
 * of it is reportable, and whether a W-9 is on file.
 *
 * It reads payments already recorded as paid (crew invoices marked PAID and
 * vendor bills whose payment status is paid). It files nothing and decides
 * nothing the W-9 does not say: a payee recorded as a corporation (or an LLC
 * taxed as one) is set aside as usually exempt, and a payee with no recorded
 * classification is treated as reportable. The report is the list to take to
 * whoever files, not the filing.
 */

export type PayeeType = "crew" | "vendor";

/** W-9 standing: on file, asked for through a W-9 request link, or neither. */
export type W9Standing = "on_file" | "requested" | "missing";

export interface Payment1099 {
  payeeType: PayeeType;
  payeeId: string;
  payeeName: string;
  email: string | null;
  personId: string | null;
  amountCents: number;
  /**
   * Card and payment-app (PayPal, Venmo) payments are reported by the card
   * company or the app on a 1099-K, so they stay off the 1099-NEC.
   */
  paidByCardOrApp: boolean;
  w9: W9Standing;
  taxClassification: TaxClassification | null;
}

export interface Payee1099Row {
  payeeType: PayeeType;
  payeeId: string;
  payeeName: string;
  email: string | null;
  personId: string | null;
  paymentCount: number;
  totalPaidCents: number;
  cardOrAppCents: number;
  reportableCents: number;
  /** Reportable total at or over the line, whatever the classification. */
  overThreshold: boolean;
  /** Recorded as a corporation or an LLC taxed as one: usually no 1099-NEC. */
  corporate: boolean;
  w9: W9Standing;
  taxClassification: TaxClassification | null;
}

/** A paid record the report could not count, named so it can be fixed. */
export interface Unreadable1099 {
  payeeName: string;
  reason: string;
}

export interface Report1099 {
  year: number;
  thresholdCents: number;
  rows: Payee1099Row[];
  /** Payees to file for: at or over the threshold and not a corporation. */
  reportableCount: number;
  reportableTotalCents: number;
  /** Payees to file for whose W-9 is not on file. */
  missingW9Count: number;
  /** Over the line but recorded as a corporation, so set aside. */
  corporateCount: number;
  unreadable: Unreadable1099[];
}

/**
 * The 1099-NEC reporting threshold for payments made in a calendar year.
 * $600 through 2025. The One Big Beautiful Bill Act raised it to $2,000 for
 * payments made after December 31, 2025, indexed for inflation from 2027; the
 * indexed figure is not published yet, so later years use $2,000 until it is.
 */
export function nec1099ThresholdCents(year: number): number {
  return year <= 2025 ? 60_000 : 200_000;
}

const CARD_OR_APP_METHODS = new Set(["CARD", "PAYPAL", "VENMO", "PAYPAL_VENMO"]);

/** True when a payment method is a card or a payment app (reported on a 1099-K). */
export function isCardOrAppMethod(method: string | null | undefined): boolean {
  if (!method) return false;
  if (CARD_OR_APP_METHODS.has(method.trim().toUpperCase())) return true;
  return /\b(card|credit|debit|paypal|venmo)\b/i.test(method);
}

const W9_RANK: Record<W9Standing, number> = { on_file: 2, requested: 1, missing: 0 };

/** Roll payments up to one row per payee, reportable totals first. */
export function build1099Rows(payments: Payment1099[], thresholdCents: number): Payee1099Row[] {
  const byPayee = new Map<string, Payee1099Row>();
  for (const payment of payments) {
    const key = `${payment.payeeType}:${payment.payeeId}`;
    let row = byPayee.get(key);
    if (!row) {
      row = {
        payeeType: payment.payeeType,
        payeeId: payment.payeeId,
        payeeName: payment.payeeName,
        email: payment.email,
        personId: payment.personId,
        paymentCount: 0,
        totalPaidCents: 0,
        cardOrAppCents: 0,
        reportableCents: 0,
        overThreshold: false,
        corporate: false,
        w9: payment.w9,
        taxClassification: payment.taxClassification,
      };
      byPayee.set(key, row);
    }
    row.paymentCount += 1;
    row.totalPaidCents += payment.amountCents;
    if (payment.paidByCardOrApp) row.cardOrAppCents += payment.amountCents;
    else row.reportableCents += payment.amountCents;
    if (W9_RANK[payment.w9] > W9_RANK[row.w9]) row.w9 = payment.w9;
    row.taxClassification ??= payment.taxClassification;
  }
  const rows = [...byPayee.values()];
  for (const row of rows) {
    row.overThreshold = row.reportableCents >= thresholdCents;
    row.corporate = isCorporateClassification(row.taxClassification);
  }
  return rows.sort(
    (a, b) => b.reportableCents - a.reportableCents || a.payeeName.localeCompare(b.payeeName),
  );
}

export function summarize1099(
  year: number,
  rows: Payee1099Row[],
  unreadable: Unreadable1099[],
): Report1099 {
  const reportable = rows.filter((row) => row.overThreshold && !row.corporate);
  return {
    year,
    thresholdCents: nec1099ThresholdCents(year),
    rows,
    reportableCount: reportable.length,
    reportableTotalCents: reportable.reduce((sum, row) => sum + row.reportableCents, 0),
    missingW9Count: reportable.filter((row) => row.w9 !== "on_file").length,
    corporateCount: rows.filter((row) => row.overThreshold && row.corporate).length,
    unreadable,
  };
}

function yearRange(year: number): { gte: Date; lt: Date } {
  return { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) };
}

/** Load the report for the current tenant scope. Call inside a tenant scope. */
export async function load1099Report(year: number): Promise<Report1099> {
  const paidIn = yearRange(year);
  const thresholdCents = nec1099ThresholdCents(year);
  const unreadable: Unreadable1099[] = [];
  // The example jobs a new workspace is given carry paid crew and vendor
  // invoices. They are fictional, so they must never reach a tax form.
  const notExample = { not: { startsWith: EXAMPLE_ID_PREFIX } };

  const [crewInvoices, undatedCrew, vendorPaid, undatedVendor] = await Promise.all([
    prisma.crewInvoice.findMany({
      where: { status: "PAID", paidAt: paidIn, id: notExample },
      select: {
        id: true,
        paymentMethod: true,
        document: { select: { formData: true } },
        crewMember: {
          select: { id: true, name: true, email: true, personId: true, w9OnFile: true, taxClassification: true },
        },
      },
    }),
    prisma.crewInvoice.findMany({
      where: { status: "PAID", paidAt: null, id: notExample },
      select: { crewMember: { select: { name: true } } },
    }),
    prisma.vendorPaymentStatus.findMany({
      where: { state: "paid", paidAt: paidIn, vendorInvoiceId: notExample },
      select: {
        method: true,
        vendorInvoice: {
          select: {
            amountCents: true,
            vendor: { select: { id: true, name: true, email: true, w9OnFile: true, taxClassification: true } },
          },
        },
      },
    }),
    prisma.vendorPaymentStatus.findMany({
      where: { state: "paid", paidAt: null, vendorInvoiceId: notExample },
      select: { vendorInvoice: { select: { invoiceNumber: true, vendor: { select: { name: true } } } } },
    }),
  ]);

  const personIds = [
    ...new Set(
      crewInvoices
        .map((invoice) => invoice.crewMember.personId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const vendorIds = [...new Set(vendorPaid.map((status) => status.vendorInvoice.vendor.id))];
  const w9Requests =
    personIds.length || vendorIds.length
      ? await prisma.w9Request.findMany({
          where: {
            OR: [{ personId: { in: personIds } }, { vendorId: { in: vendorIds } }],
            status: { in: ["RECEIVED", "REQUESTED", "VIEWED"] },
          },
          select: { personId: true, vendorId: true, status: true },
        })
      : [];
  // Keyed "person:<id>" / "vendor:<id>": a request targets exactly one payee.
  const w9ByPayee = new Map<string, W9Standing>();
  for (const request of w9Requests) {
    const key = request.personId ? `person:${request.personId}` : `vendor:${request.vendorId}`;
    const standing: W9Standing = request.status === "RECEIVED" ? "on_file" : "requested";
    const prior = w9ByPayee.get(key);
    if (!prior || W9_RANK[standing] > W9_RANK[prior]) w9ByPayee.set(key, standing);
  }

  const payments: Payment1099[] = [];
  for (const invoice of crewInvoices) {
    const member = invoice.crewMember;
    const amount = resolveCrewInvoiceCents(invoice.document.formData);
    if (!amount.resolved) {
      unreadable.push({ payeeName: member.name, reason: "Paid crew invoice with no readable amount" });
      continue;
    }
    const w9: W9Standing = member.w9OnFile
      ? "on_file"
      : (member.personId && w9ByPayee.get(`person:${member.personId}`)) || "missing";
    payments.push({
      payeeType: "crew",
      payeeId: member.id,
      payeeName: member.name,
      email: member.email,
      personId: member.personId,
      amountCents: amount.cents,
      paidByCardOrApp: isCardOrAppMethod(invoice.paymentMethod),
      w9,
      taxClassification: member.taxClassification,
    });
  }
  for (const status of vendorPaid) {
    const vendor = status.vendorInvoice.vendor;
    payments.push({
      payeeType: "vendor",
      payeeId: vendor.id,
      payeeName: vendor.name,
      email: vendor.email,
      personId: null,
      amountCents: status.vendorInvoice.amountCents,
      paidByCardOrApp: isCardOrAppMethod(status.method),
      w9: vendor.w9OnFile ? "on_file" : (w9ByPayee.get(`vendor:${vendor.id}`) ?? "missing"),
      taxClassification: vendor.taxClassification,
    });
  }
  for (const invoice of undatedCrew) {
    unreadable.push({ payeeName: invoice.crewMember.name, reason: "Crew invoice marked paid with no paid date" });
  }
  for (const status of undatedVendor) {
    unreadable.push({
      payeeName: status.vendorInvoice.vendor.name,
      reason: `Bill ${status.vendorInvoice.invoiceNumber} marked paid with no paid date`,
    });
  }

  return summarize1099(year, build1099Rows(payments, thresholdCents), unreadable);
}

const W9_LABELS: Record<W9Standing, string> = {
  on_file: "On file",
  requested: "Requested",
  missing: "Missing",
};

export function w9Label(standing: W9Standing): string {
  return W9_LABELS[standing];
}

function csvCell(value: string): string {
  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function dollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** The report as CSV: reportable payees first, then the rest for review. */
export function report1099Csv(report: Report1099): string {
  const header = [
    "Payee",
    "Type",
    "Email",
    "1099-NEC box 1 (reportable)",
    "Paid by card or app (1099-K, excluded)",
    "Total paid",
    "Payments",
    "W-9",
    "Tax classification",
    `At or over $${dollars(report.thresholdCents)}`,
    "File a 1099-NEC",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of report.rows) {
    lines.push(
      [
        row.payeeName,
        row.payeeType === "crew" ? "Crew" : "Vendor",
        row.email ?? "",
        dollars(row.reportableCents),
        dollars(row.cardOrAppCents),
        dollars(row.totalPaidCents),
        String(row.paymentCount),
        w9Label(row.w9),
        taxClassificationLabel(row.taxClassification),
        row.overThreshold ? "Yes" : "No",
        !row.overThreshold ? "No" : row.corporate ? "No (corporation)" : "Yes",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

/** Default year: last year through March (filing season), otherwise this year. */
export function default1099Year(now: Date = new Date()): number {
  const year = now.getUTCFullYear();
  return now.getUTCMonth() <= 2 ? year - 1 : year;
}

/** Parse a ?year= value, falling back to the default for anything unreasonable. */
export function parse1099Year(raw: string | null | undefined, now: Date = new Date()): number {
  const year = Number(raw);
  if (Number.isInteger(year) && year >= 2000 && year <= now.getUTCFullYear()) return year;
  return default1099Year(now);
}
