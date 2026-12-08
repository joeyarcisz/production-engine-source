import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";

function realPostgresUrl(): string {
  const url =
    process.env.TEST_CONCURRENCY_DATABASE_URL ??
    process.env.TEST_DATABASE_URL;
  assert.ok(
    url && !/connection_limit=1\b/.test(url),
    "client-invoice payment integration requires TEST_CONCURRENCY_DATABASE_URL or TEST_DATABASE_URL for a real multi-connection Postgres",
  );
  return url;
}

let tenantAId = "";
let tenantBId = "";
let invoiceAId = "";

before(async () => {
  const url = realPostgresUrl();
  process.env.POSTGRES_PRISMA_URL = url;
  process.env.POSTGRES_URL_NON_POOLING = url;
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      POSTGRES_PRISMA_URL: url,
      POSTGRES_URL_NON_POOLING: url,
    },
    stdio: "pipe",
  });

  const { prismaUnsafe } = await import("../../lib/prisma");
  const suffix = Date.now().toString(36);
  const tenantA = await prismaUnsafe.tenant.create({
    data: { slug: `payment-a-${suffix}`, name: "Payment tenant A" },
  });
  const tenantB = await prismaUnsafe.tenant.create({
    data: { slug: `payment-b-${suffix}`, name: "Payment tenant B" },
  });
  tenantAId = tenantA.id;
  tenantBId = tenantB.id;

  const seedTenant = async (tenantId: string, label: string) => {
    const client = await prismaUnsafe.client.create({
      data: { tenantId, name: `${label} client` },
    });
    const contact = await prismaUnsafe.contact.create({
      data: { tenantId, clientId: client.id, name: `${label} contact` },
    });
    const project = await prismaUnsafe.project.create({
      data: {
        tenantId,
        clientId: client.id,
        contactId: contact.id,
        name: `${label} project`,
      },
    });
    await prismaUnsafe.tenantConfig.create({
      data: {
        tenantId,
        companyName: label,
        homeMarket: "Dallas, TX",
        documentNumberPrefix: label,
        ianaTimezone: "America/Chicago",
      },
    });
    return prismaUnsafe.clientInvoice.create({
      data: {
        tenantId,
        projectId: project.id,
        contactId: contact.id,
        number: `${label}-INV-000001`,
        status: "sent",
        subtotalCents: 10_000,
        taxCents: 825,
        totalCents: 10_825,
        issuedAt: new Date("2026-07-01T12:00:00.000Z"),
        dueAt: new Date("2026-08-01T12:00:00.000Z"),
      },
    });
  };

  invoiceAId = (await seedTenant(tenantAId, "A")).id;
  await seedTenant(tenantBId, "B");
});

after(async () => {
  const { deleteTenant } = await import("../../scripts/delete-tenant");
  const { prismaUnsafe } = await import("../../lib/prisma");
  if (tenantAId) await deleteTenant(tenantAId);
  if (tenantBId) await deleteTenant(tenantBId);
  await prismaUnsafe.$disconnect();
});

test("payments settle exactly, replay idempotently, reject overpayment, and reverse append-only", async () => {
  const { withTenant } = await import("../../lib/tenant-context");
  const {
    ClientInvoicePaymentError,
    recordClientInvoicePayment,
    reverseClientInvoicePayment,
  } = await import("../../lib/client-invoice-payment");
  const { prisma } = await import("../../lib/prisma");

  const receivedOne = new Date("2026-07-10T15:00:00.000Z");
  const firstInput = {
    invoiceId: invoiceAId,
    amountCents: 4_000,
    receivedAt: receivedOne,
    method: "ACH" as const,
    reference: "bank-001",
    note: "First installment",
    idempotencyKey: "receipt-001",
    now: new Date("2026-07-10T16:00:00.000Z"),
  };

  const [first, replay] = await withTenant({ tenantId: tenantAId }, () =>
    Promise.all([
      recordClientInvoicePayment(firstInput),
      recordClientInvoicePayment(firstInput),
    ]),
  );
  assert.equal(first.payment.id, replay.payment.id);
  assert.equal([first.replayed, replay.replayed].filter(Boolean).length, 1);
  assert.equal(first.summary.receivedCents, 4_000);
  assert.equal(first.summary.balanceCents, 6_825);
  assert.equal(first.summary.status, "sent");

  await assert.rejects(
    withTenant({ tenantId: tenantAId }, () =>
      recordClientInvoicePayment({ ...firstInput, amountCents: 4_001 }),
    ),
    (error: unknown) =>
      error instanceof ClientInvoicePaymentError &&
      error.code === "idempotency_conflict",
  );

  const settled = await withTenant({ tenantId: tenantAId }, () =>
    recordClientInvoicePayment({
      invoiceId: invoiceAId,
      amountCents: 6_825,
      receivedAt: new Date("2026-07-20T15:00:00.000Z"),
      method: "WIRE",
      reference: "wire-002",
      idempotencyKey: "receipt-002",
      now: new Date("2026-07-20T16:00:00.000Z"),
    }),
  );
  assert.equal(settled.summary.balanceCents, 0);
  assert.equal(settled.summary.status, "paid");
  assert.equal(
    settled.summary.latestActiveReceiptAt?.toISOString(),
    "2026-07-20T15:00:00.000Z",
  );

  await assert.rejects(
    withTenant({ tenantId: tenantAId }, () =>
      recordClientInvoicePayment({
        invoiceId: invoiceAId,
        amountCents: 1,
        receivedAt: new Date("2026-07-21T15:00:00.000Z"),
        method: "OTHER",
        idempotencyKey: "receipt-overpay",
      }),
    ),
    (error: unknown) =>
      error instanceof ClientInvoicePaymentError && error.code === "overpayment",
  );

  const reversed = await withTenant({ tenantId: tenantAId }, () =>
    reverseClientInvoicePayment({
      invoiceId: invoiceAId,
      paymentId: first.payment.id,
      idempotencyKey: "reverse-001",
      reversedAt: new Date("2026-08-03T15:00:00.000Z"),
      reason: "Receipt was posted to the wrong invoice",
      now: new Date("2026-08-03T16:00:00.000Z"),
    }),
  );
  assert.equal(reversed.payment.kind, "REVERSAL");
  assert.equal(reversed.payment.reversalOfPaymentId, first.payment.id);
  assert.equal(reversed.summary.receivedCents, 6_825);
  assert.equal(reversed.summary.balanceCents, 4_000);
  assert.equal(reversed.summary.status, "overdue");

  const persisted = await withTenant({ tenantId: tenantAId }, async () => ({
    invoice: await prisma.clientInvoice.findFirst({
      where: { id: invoiceAId },
      select: { status: true, paidAt: true },
    }),
    rows: await prisma.clientInvoicePayment.findMany({
      where: { invoiceId: invoiceAId },
      orderBy: { createdAt: "asc" },
    }),
    paidProjection: await prisma.revenueLedgerEntry.findFirst({
      where: {
        sourceType: "client_invoice",
        sourceId: invoiceAId,
        lifecycleStage: "paid",
        voidedAt: null,
      },
    }),
  }));
  assert.equal(persisted.invoice?.status, "overdue");
  assert.equal(persisted.invoice?.paidAt, null);
  assert.equal(persisted.rows.length, 3);
  assert.equal(persisted.rows[0].kind, "RECEIPT");
  assert.equal(
    persisted.paidProjection?.amountCents,
    6_825,
    "the derived paid-stage projection must follow active receipts after reversal",
  );

  await assert.rejects(
    withTenant({ tenantId: tenantAId }, () =>
      reverseClientInvoicePayment({
        invoiceId: invoiceAId,
        paymentId: first.payment.id,
        idempotencyKey: "reverse-002",
        reversedAt: new Date("2026-08-04T15:00:00.000Z"),
        reason: "Second reversal must fail",
      }),
    ),
    (error: unknown) =>
      error instanceof ClientInvoicePaymentError &&
      error.code === "already_reversed",
  );
});

test("tenant scoping denies a neighbouring workspace payment write", async () => {
  const { withTenant } = await import("../../lib/tenant-context");
  const {
    ClientInvoicePaymentError,
    recordClientInvoicePayment,
  } = await import("../../lib/client-invoice-payment");

  await assert.rejects(
    withTenant({ tenantId: tenantBId }, () =>
      recordClientInvoicePayment({
        invoiceId: invoiceAId,
        amountCents: 1_000,
        receivedAt: new Date("2026-07-10T15:00:00.000Z"),
        method: "CHECK",
        idempotencyKey: "tenant-b-foreign-invoice",
      }),
    ),
    (error: unknown) =>
      error instanceof ClientInvoicePaymentError &&
      error.code === "invoice_not_found" &&
      error.httpStatus === 404,
  );
});
