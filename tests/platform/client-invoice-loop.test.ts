import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { summarizeClientInvoiceRevenue } from "../../lib/project-financials";
import { renderClientInvoiceLines } from "../../lib/client-invoice-pdf";

const read = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");

// ── Reconciliation ────────────────────────────────────────────────────────
// The reproduced defect: the guided-example project carries an $81,000.00 PAID
// ClientInvoice (8100000 cents) and ZERO RevenueLedgerEntry rows, because the
// ledger was only ever written by the two invoice API routes. Revenue read from
// the ledger therefore showed $0.00 next to a paid invoice.

test("a paid invoice is billed AND collected, in exact cents", () => {
  const summary = summarizeClientInvoiceRevenue([
    {
      status: "paid",
      subtotalCents: 8_100_000,
      totalCents: 8_100_000,
      payments: [
        {
          id: "receipt-1",
          kind: "RECEIPT",
          amountCents: 8_100_000,
          receivedAt: new Date("2026-07-24T15:00:00.000Z"),
          reversalOfPaymentId: null,
        },
      ],
    },
  ]);
  assert.equal(summary.receivedCents, 8_100_000);
  // A paid invoice is still a billed invoice. Reporting 0 here told the
  // producer the work was un-billed and to invoice the same $81,000 twice.
  assert.equal(summary.invoicedCents, 8_100_000);
  assert.equal(summary.expectedCents, 0);
  assert.equal(summary.outstandingCents, 0);
});

test("client invoice revenue buckets match the backlog/AR reconciliation keys", () => {
  const summary = summarizeClientInvoiceRevenue([
    { status: "draft", subtotalCents: 100_00, totalCents: 108_25 },
    { status: "sent", subtotalCents: 200_00, totalCents: 216_50 },
    { status: "overdue", subtotalCents: 400_00, totalCents: 433_00 },
    {
      status: "paid",
      subtotalCents: 800_00,
      totalCents: 866_00,
      payments: [
        {
          id: "receipt-paid",
          kind: "RECEIPT",
          amountCents: 866_00,
          receivedAt: new Date("2026-07-24T15:00:00.000Z"),
          reversalOfPaymentId: null,
        },
      ],
    },
    { status: "void", totalCents: 999_999_00 },
  ]);
  // Billing stays on the pre-tax base. Cash and AR use tax-inclusive totals.
  assert.deepEqual(summary, {
    expectedCents: 100_00,
    invoicedCents: 200_00 + 400_00 + 800_00,
    billedTotalCents: 216_50 + 433_00 + 866_00,
    receivedCents: 866_00,
    outstandingCents: 216_50 + 433_00,
  });
});

test("partial receipts drive collected cash and tax-inclusive AR", () => {
  const summary = summarizeClientInvoiceRevenue([
    {
      status: "sent",
      subtotalCents: 100_00,
      totalCents: 108_25,
      payments: [
        {
          id: "partial",
          kind: "RECEIPT",
          amountCents: 40_00,
          receivedAt: new Date("2026-07-24T15:00:00.000Z"),
          reversalOfPaymentId: null,
        },
      ],
    },
  ]);
  assert.equal(summary.invoicedCents, 100_00);
  assert.equal(summary.receivedCents, 40_00);
  assert.equal(summary.outstandingCents, 68_25);
});

test("project financials read client invoices, not a derived ledger projection", () => {
  const source = read("lib/project-financials.ts");
  assert.match(source, /summarizeClientInvoiceRevenue\(clientInvoices\)/);
  // Ledger client_invoice rows must be excluded or every invoice is counted twice.
  assert.match(source, /sourceType:\s*\{\s*not:\s*"client_invoice"\s*\}/);
});

// ── Lifecycle UI ──────────────────────────────────────────────────────────
// The lifecycle PATCH route had zero UI callers, so a created invoice was
// stuck in `draft` forever from inside the product.

test("the invoice lifecycle PATCH route has a UI caller", () => {
  const source = read("components/admin/finance/InvoiceLifecycleActions.tsx");
  assert.match(
    source,
    /\/api\/production\/projects\/\$\{projectId\}\/invoices\/\$\{invoiceId\}/,
  );
  assert.match(source, /method: "PATCH"/);
  // Offered moves are gated by the same predicate the server enforces.
  assert.match(source, /canTransitionClientInvoice\(status, action\.status\)/);
});

test("the invoice detail page mounts the lifecycle controls and the PDF link", () => {
  const source = read(
    "app/app/production/projects/[id]/invoicing/[invoiceId]/page.tsx",
  );
  assert.match(source, /<InvoiceLifecycleActions/);
  assert.match(source, /invoices\/\$\{invoice\.id\}\/pdf/);
  // Scoped bare-id lookups use findFirst, never findUnique.
  assert.match(source, /clientInvoice\.findFirst/);
  assert.doesNotMatch(source, /findUnique/);
  assert.match(source, /runPageInTenantScope/);
  assert.match(source, /<InvoicePaymentForm/);
  assert.match(source, /<InvoicePaymentLedger/);
  assert.match(source, /payment\.balanceCents/);
});

test("payment UI sends explicit idempotency keys and describes the manual boundary", () => {
  const form = read("components/admin/finance/InvoicePaymentForm.tsx");
  const ledger = read("components/admin/finance/InvoicePaymentLedger.tsx");
  assert.match(form, /"Idempotency-Key": key/);
  assert.match(form, /does not move money/);
  assert.match(ledger, /"Idempotency-Key": key/);
  assert.match(ledger, /Record full reversal/);
});

test("payment routes preserve the central production-section gate", () => {
  for (const route of [
    "app/api/production/projects/[id]/invoices/[invoiceId]/payments/route.ts",
    "app/api/production/projects/[id]/invoices/[invoiceId]/payments/[paymentId]/reverse/route.ts",
  ]) {
    const source = read(route);
    assert.match(source, /withTenantRoute/);
    assert.doesNotMatch(source, /requireSection\("financials"\)/);
    assert.match(source, /toPublicClientInvoicePayment/);
    assert.doesNotMatch(source, /NextResponse\.json\(result\s*[,)]/);
  }
});

test("invoice list serializes every nested payment before returning it", () => {
  const source = read("app/api/production/projects/[id]/invoices/route.ts");
  assert.match(source, /toPublicClientInvoicePayment/);
  assert.match(
    source,
    /payments:\s*invoice\.payments\.map\(toPublicClientInvoicePayment\)/,
  );
  assert.match(
    source,
    /summarizeInvoicePayments\(invoice\.totalCents, invoice\.payments\)/,
    "payment summaries must continue to use the complete stored rows",
  );
  const spreadIndex = source.indexOf("...invoice");
  const publicPaymentsIndex = source.indexOf(
    "payments: invoice.payments.map(toPublicClientInvoicePayment)",
  );
  assert.ok(spreadIndex >= 0 && publicPaymentsIndex > spreadIndex);
  for (const internalField of [
    "tenantId",
    "idempotencyKey",
    "payloadHash",
    "createdByUserId",
  ]) {
    assert.doesNotMatch(
      source.slice(publicPaymentsIndex, source.indexOf("paymentSummary", publicPaymentsIndex)),
      new RegExp(internalField),
    );
  }
});

test("invoice PATCH freezes commercial terms without freezing lifecycle or internal fields", () => {
  const source = read(
    "app/api/production/projects/[id]/invoices/[invoiceId]/route.ts",
  );
  assert.match(source, /canEditClientInvoiceTerms/);
  assert.match(source, /parsed\.data\.lineItems !== undefined/);
  assert.match(source, /parsed\.data\.memo !== undefined/);
  assert.match(source, /parsed\.data\.dueAt !== undefined/);
  assert.match(
    source,
    /existing\.status === "paid" \|\| existing\.status === "void"/,
  );
  assert.match(source, /canTransitionClientInvoice/);
  assert.match(source, /notes:\s*parsed\.data\.notes/);
  assert.match(
    source,
    /externalPaymentMethod:\s*parsed\.data\.externalPaymentMethod/,
  );
});

test("issued schedule rows lock their immutable terms in the editor", () => {
  const source = read("components/admin/finance/ProjectInvoiceCreate.tsx");
  assert.equal(
    source.match(/disabled=\{row\.invoiced\}/g)?.length,
    3,
    "label, percent, and due-offset inputs must be disabled only for issued rows",
  );
  assert.match(source, /Issued milestone terms locked/);
  assert.doesNotMatch(
    source,
    /item\.key === row\.key\s*\?\s*\{ \.\.\.item, key:/,
    "the stable milestone key must never be editable",
  );
});

test("invoice APIs do not accept authoritative tax or manual paid state", () => {
  const create = read("app/api/production/projects/[id]/invoices/route.ts");
  const detail = read("app/api/production/projects/[id]/invoices/[invoiceId]/route.ts");
  assert.doesNotMatch(create, /taxCents:\s*z\./);
  assert.doesNotMatch(detail, /taxCents:\s*z\./);
  const statusEnum = detail.match(/status:\s*z\.enum\(\[([^\]]*)\]/)?.[1];
  assert.ok(statusEnum, "invoice PATCH must validate status through an explicit enum");
  assert.doesNotMatch(statusEnum, /"paid"/);
  assert.match(detail, /payment evidence cannot be voided/);
});

test("creating an invoice lands on the invoice, not a nonexistent document", () => {
  const source = read("components/admin/finance/ProjectInvoiceCreate.tsx");
  assert.doesNotMatch(source, /router\.push\(`\/app\/documents\/\$\{data\.id\}`\)/);
  assert.match(source, /invoicing\/\$\{data\.id\}/);
});

// ── Client-facing PDF ─────────────────────────────────────────────────────

test("the invoice PDF renders exact money and is de-branded", () => {
  const lines = renderClientInvoiceLines({
    companyName: "Northfork Pictures",
    ianaTimezone: "UTC",
    currency: "USD",
    number: "NFP-INV-000001",
    projectName: "Northstar Launch Film",
    status: "paid",
    issuedAt: new Date("2026-07-15T15:00:00.000Z"),
    dueAt: new Date("2026-07-30T15:00:00.000Z"),
    paidAt: new Date("2026-07-24T15:00:00.000Z"),
    billTo: { name: "Avery Cole", company: "Northstar", email: "a@example.invalid" },
    lineItems: [
      {
        description: "50% production deposit",
        quantity: 1,
        unitAmountCents: 8_100_000,
        amountCents: 8_100_000,
      },
    ],
    subtotalCents: 8_100_000,
    taxCents: 0,
    totalCents: 8_100_000,
    memo: null,
    notes: null,
  });
  const text = lines.join("\n");
  // 8100000 cents must print as $81,000.00, never $8,100,000.00.
  assert.match(text, /Total due: \$81,000\.00/);
  assert.match(text, /1 x \$81,000\.00 = \$81,000\.00/);
  assert.doesNotMatch(text, /\$8,100,000/);
  // Company identity comes from TenantConfig, never a donor literal.
  assert.match(text, /Northfork Pictures/);
  assert.doesNotMatch(text, /Geared Like A Machine|gearedlikeamachine/i);
  assert.match(text, /Issued: Jul 15, 2026/);
});

test("the invoice PDF route is tenant-scoped", () => {
  const source = read(
    "app/api/production/projects/[id]/invoices/[invoiceId]/pdf/route.ts",
  );
  assert.match(source, /withTenantRoute\(GETInner\)/);
  assert.match(source, /assertProjectTenant\(id, auth\.tenantId\)/);
});
