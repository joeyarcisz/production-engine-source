import { prisma } from "@/lib/prisma";
import { formatInvoiceCents } from "@/lib/invoice-display";

/**
 * The client-facing invoice PDF: the artifact a producer actually sends to get
 * paid. Without it the invoice lifecycle has no output.
 *
 * Field structure and section order are ported from the donor's client-invoice
 * document renderer:
 *   - gearedlikeamachine/lib/document-pdf-hydrate.ts:198-238 (the
 *     `case "client-invoice"` payload: invoiceNumber / invoiceDate / dueDate /
 *     poNumber / projectName / billFrom / billTo / lineItems / subtotal /
 *     discount / tax / totalDue / paymentTerms / notes)
 *   - gearedlikeamachine/components/documents/web/views.tsx:47-140 (InvoiceView
 *     section order: header meta, From / To, Line Items table with
 *     Description / Qty / Rate / Amount, then the money rows)
 *
 * Two seam differences from the donor are applied here:
 *   - The donor stores Float DOLLARS. This repo stores integer CENTS, so every
 *     amount goes through formatInvoiceCents() (cents / 100) at this single
 *     display boundary and is never divided anywhere else.
 *   - The donor hardcodes its own company name, address, and site email in
 *     `billFrom`. This repo is multi-tenant, so "From" is read from
 *     TenantConfig.companyName and dates are rendered in
 *     TenantConfig.ianaTimezone.
 *
 * Rendering uses the same dependency-free PDF writer as lib/equipment-pdf.ts
 * rather than adding a renderer dependency.
 */

function escapePdf(value: string) {
  return value.replace(/([\\()])/g, "\\$1").replace(/[^\x20-\x7e]/g, "?");
}

function textPdf(lines: string[]): Uint8Array {
  const content = [
    "BT",
    "/F1 11 Tf",
    "48 744 Td",
    ...lines
      .flatMap((line, index) => [
        index ? "0 -16 Td" : "",
        `(${escapePdf(line)}) Tj`,
      ])
      .filter(Boolean),
    "ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n `)
    .join(
      "\n",
    )}\ntrailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

function formatDate(value: Date | null, timeZone: string): string {
  if (!value) return "";
  return value.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone,
  });
}

/** Trim a quantity for display: 1 renders as "1", 2.5 renders as "2.5". */
function formatQuantity(quantity: number): string {
  return Number.isInteger(quantity) ? String(quantity) : String(quantity);
}

export interface ClientInvoicePdfLine {
  description: string;
  quantity: number;
  unitAmountCents: number;
  amountCents: number;
}

export interface ClientInvoicePdfInput {
  companyName: string;
  ianaTimezone: string;
  currency: string;
  number: string;
  projectName: string;
  status: string;
  issuedAt: Date | null;
  dueAt: Date | null;
  paidAt: Date | null;
  billTo: {
    name: string;
    company: string | null;
    email: string | null;
  };
  lineItems: ClientInvoicePdfLine[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  memo: string | null;
  notes: string | null;
}

/**
 * Build the printed lines for an invoice. Pure so the exact rendered money can
 * be asserted in a test without a database.
 */
export function renderClientInvoiceLines(
  input: ClientInvoicePdfInput,
): string[] {
  const money = (cents: number) => formatInvoiceCents(cents, input.currency);
  const lines: string[] = [
    input.companyName,
    "INVOICE",
    "",
    `Invoice #: ${input.number}`,
    `Project: ${input.projectName}`,
    `Status: ${input.status.toUpperCase()}`,
  ];
  const issued = formatDate(input.issuedAt, input.ianaTimezone);
  if (issued) lines.push(`Issued: ${issued}`);
  const due = formatDate(input.dueAt, input.ianaTimezone);
  if (due) lines.push(`Due: ${due}`);
  const paid = formatDate(input.paidAt, input.ianaTimezone);
  if (paid) lines.push(`Paid: ${paid}`);

  lines.push("", "BILL TO", input.billTo.name);
  if (input.billTo.company && input.billTo.company !== input.billTo.name) {
    lines.push(input.billTo.company);
  }
  if (input.billTo.email) lines.push(input.billTo.email);

  lines.push("", "LINE ITEMS", "Description / Qty / Rate / Amount");
  for (const item of input.lineItems) {
    lines.push(
      `${item.description}  ${formatQuantity(item.quantity)} x ${money(item.unitAmountCents)} = ${money(item.amountCents)}`,
    );
  }

  lines.push("", `Subtotal: ${money(input.subtotalCents)}`);
  if (input.taxCents !== 0) lines.push(`Tax: ${money(input.taxCents)}`);
  lines.push(`Total due: ${money(input.totalCents)}`);

  if (input.memo) lines.push("", `Memo: ${input.memo}`);
  if (input.notes) lines.push("", `Notes: ${input.notes}`);
  return lines;
}

/**
 * Load and render one invoice. Callers must already be inside tenant scope; the
 * lookup is a scoped bare-id `findFirst` narrowed by projectId, never a
 * `findUnique`.
 */
export async function generateClientInvoicePDF(
  projectId: string,
  invoiceId: string,
): Promise<{ buffer: Uint8Array; filename: string } | null> {
  const [invoice, config] = await Promise.all([
    prisma.clientInvoice.findFirst({
      where: { id: invoiceId, projectId },
      include: {
        project: { select: { name: true } },
        contact: { select: { name: true, company: true, email: true } },
        lineItems: { orderBy: { sortOrder: "asc" } },
      },
    }),
    prisma.tenantConfig.findFirst({
      select: { companyName: true, ianaTimezone: true },
    }),
  ]);
  if (!invoice) return null;

  const lines = renderClientInvoiceLines({
    companyName: config?.companyName?.trim() || "Production Engine Workspace",
    ianaTimezone: config?.ianaTimezone || "UTC",
    currency: invoice.currency,
    number: invoice.number,
    projectName: invoice.project.name,
    status: invoice.status,
    issuedAt: invoice.issuedAt,
    dueAt: invoice.dueAt,
    paidAt: invoice.paidAt,
    billTo: {
      name: invoice.contact.name,
      company: invoice.contact.company,
      email: invoice.contact.email,
    },
    lineItems: invoice.lineItems.map((item) => ({
      description: item.description,
      quantity: Number(item.quantity),
      unitAmountCents: item.unitAmountCents,
      amountCents: item.amountCents,
    })),
    subtotalCents: invoice.subtotalCents,
    taxCents: invoice.taxCents,
    totalCents: invoice.totalCents,
    memo: invoice.memo,
    notes: invoice.notes,
  });

  return {
    buffer: textPdf(lines),
    filename: `invoice-${invoice.number}.pdf`,
  };
}
