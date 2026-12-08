import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import {
  build1099Rows,
  default1099Year,
  isCardOrAppMethod,
  nec1099ThresholdCents,
  parse1099Year,
  report1099Csv,
  summarize1099,
  type Payment1099,
} from "../../lib/tax-1099";
import { startDatabase } from "./helpers/ephemeral-db";

const payment = (overrides: Partial<Payment1099>): Payment1099 => ({
  payeeType: "crew",
  payeeId: "crew-1",
  payeeName: "Jordan Lee",
  email: null,
  personId: null,
  amountCents: 100_000,
  paidByCardOrApp: false,
  w9: "missing",
  taxClassification: null,
  ...overrides,
});

test("the 1099-NEC line is $600 through 2025 and $2,000 from 2026", () => {
  assert.equal(nec1099ThresholdCents(2024), 60_000);
  assert.equal(nec1099ThresholdCents(2025), 60_000);
  assert.equal(nec1099ThresholdCents(2026), 200_000);
  assert.equal(nec1099ThresholdCents(2027), 200_000);
});

test("card and payment-app methods are 1099-K, everything else is reportable", () => {
  for (const method of ["CARD", "PAYPAL", "VENMO", "PAYPAL_VENMO", "credit card", "Amex card", "paypal"]) {
    assert.equal(isCardOrAppMethod(method), true, method);
  }
  for (const method of ["ACH", "CHECK", "WIRE", "ZELLE", "bank", null, undefined, ""]) {
    assert.equal(isCardOrAppMethod(method), false, String(method));
  }
});

test("payments roll up per payee; card money is shown but not reportable; the line is inclusive", () => {
  const rows = build1099Rows(
    [
      payment({ amountCents: 150_000 }),
      payment({ amountCents: 50_000 }),
      payment({ amountCents: 90_000, paidByCardOrApp: true }),
      payment({ payeeId: "crew-2", payeeName: "Sam Rivera", amountCents: 199_999 }),
      payment({ payeeType: "vendor", payeeId: "crew-1", payeeName: "Olympic Grip", amountCents: 300_000, w9: "on_file" }),
    ],
    200_000,
  );
  assert.deepEqual(
    rows.map((row) => [row.payeeType, row.payeeName, row.reportableCents, row.cardOrAppCents, row.paymentCount, row.overThreshold]),
    [
      ["vendor", "Olympic Grip", 300_000, 0, 1, true],
      ["crew", "Jordan Lee", 200_000, 90_000, 3, true],
      ["crew", "Sam Rivera", 199_999, 0, 1, false],
    ],
    "a crew member and a vendor that share an id stay separate payees",
  );
  const report = summarize1099(2026, rows, []);
  assert.equal(report.reportableCount, 2);
  assert.equal(report.reportableTotalCents, 500_000);
  assert.equal(report.missingW9Count, 1, "Jordan is over with no W-9; Sam is under the line");
  assert.equal(report.corporateCount, 0);
});

test("a corporation over the line is set aside, not filed for; an LLC taxed as a partnership is filed for", () => {
  const rows = build1099Rows(
    [
      payment({ payeeType: "vendor", payeeId: "v1", payeeName: "Big Rentals Inc", amountCents: 900_000, w9: "on_file", taxClassification: "C_CORPORATION" }),
      payment({ payeeType: "vendor", payeeId: "v2", payeeName: "Grip Co LLC", amountCents: 500_000, w9: "on_file", taxClassification: "LLC_S_CORPORATION" }),
      payment({ payeeType: "vendor", payeeId: "v3", payeeName: "Two Guys LLC", amountCents: 400_000, w9: "missing", taxClassification: "LLC_PARTNERSHIP" }),
      payment({ payeeId: "c1", amountCents: 300_000, taxClassification: "INDIVIDUAL" }),
    ],
    200_000,
  );
  const report = summarize1099(2026, rows, []);
  assert.deepEqual(
    rows.map((row) => [row.payeeName, row.overThreshold, row.corporate]),
    [
      ["Big Rentals Inc", true, true],
      ["Grip Co LLC", true, true],
      ["Two Guys LLC", true, false],
      ["Jordan Lee", true, false],
    ],
  );
  assert.equal(report.reportableCount, 2);
  assert.equal(report.reportableTotalCents, 700_000);
  assert.equal(report.corporateCount, 2);
  assert.equal(report.missingW9Count, 2, "the partnership LLC and Jordan have no W-9");
  const csv = report1099Csv(report).trim().split("\r\n");
  assert.match(csv[0], /,Tax classification,At or over \$2000\.00,File a 1099-NEC$/);
  assert.match(csv[1], /^Big Rentals Inc,Vendor,,9000\.00,.*,On file,C corporation,Yes,No \(corporation\)$/);
  assert.match(csv[3], /,LLC taxed as a partnership,Yes,Yes$/);
});

test("a W-9 on file for any payment counts for the payee", () => {
  const [row] = build1099Rows([payment({ w9: "missing" }), payment({ w9: "on_file" })], 60_000);
  assert.equal(row.w9, "on_file");
});

test("the CSV quotes commas and defuses spreadsheet formulas", () => {
  const rows = build1099Rows(
    [payment({ payeeName: "Lee, Jordan", amountCents: 250_000 }), payment({ payeeId: "x", payeeName: "=HYPERLINK(1)", amountCents: 100 })],
    200_000,
  );
  const csv = report1099Csv(summarize1099(2026, rows, []));
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Payee,Type,Email,1099-NEC box 1 \(reportable\)/);
  assert.match(lines[0], /At or over \$2000\.00,File a 1099-NEC$/);
  assert.equal(lines[1], '"Lee, Jordan",Crew,,2500.00,0.00,2500.00,1,Missing,Not recorded,Yes,Yes');
  assert.ok(lines[2].startsWith("'=HYPERLINK(1)"), lines[2]);
});

test("the default year is last year through March, this year after", () => {
  assert.equal(default1099Year(new Date("2027-01-15T12:00:00Z")), 2026);
  assert.equal(default1099Year(new Date("2027-03-31T12:00:00Z")), 2026);
  assert.equal(default1099Year(new Date("2026-09-26T12:00:00Z")), 2026);
  const now = new Date("2026-09-26T12:00:00Z");
  assert.equal(parse1099Year("2025", now), 2025);
  assert.equal(parse1099Year("2031", now), 2026, "a future year falls back");
  assert.equal(parse1099Year("abc", now), 2026);
  assert.equal(parse1099Year(null, now), 2026);
});

// --- DB: what counts as paid, and whose W-9 is on file --------------------

let db: Awaited<ReturnType<typeof startDatabase>>;
before(async () => {
  db = await startDatabase();
  if (db) {
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
  }
});
after(async () => {
  await db?.stop();
});

test("the report counts only payments marked paid in the year, per workspace", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  const { prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { load1099Report } = await import("../../lib/tax-1099");

  const seed = async (slug: string) => {
    const tenant = await prismaUnsafe.tenant.create({ data: { slug, name: slug } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client" } });
    const project = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Spot" } });
    const template = await prismaUnsafe.documentTemplate.create({
      data: { tenantId: tenant.id, name: "Crew Invoice", slug: "crew-invoice", category: "FINANCIAL", description: "Crew invoice", fieldSchema: { sections: [] } },
    });
    return { tenant, project, template };
  };
  const { tenant, project, template } = await seed("tax-1099-a");
  const other = await seed("tax-1099-b");

  const crewInvoice = async (
    scope: { tenant: { id: string }; project: { id: string }; template: { id: string } },
    crewMemberId: string,
    formData: Record<string, unknown>,
    data: { status: "SENT" | "RETURNED" | "PAID"; paidAt?: Date | null; paymentMethod?: "ACH" | "CARD" },
  ) => {
    const document = await prismaUnsafe.document.create({
      data: { tenantId: scope.tenant.id, templateId: scope.template.id, projectId: scope.project.id, status: "COMPLETED", formData: formData as never },
    });
    return prismaUnsafe.crewInvoice.create({ data: { tenantId: scope.tenant.id, documentId: document.id, crewMemberId, ...data } });
  };

  const person = await prismaUnsafe.person.create({ data: { tenantId: tenant.id, displayName: "Jordan Lee" } });
  const jordan = await prismaUnsafe.crewMember.create({
    data: { tenantId: tenant.id, name: "Jordan Lee", role: "Gaffer", personId: person.id },
  });
  const sam = await prismaUnsafe.crewMember.create({ data: { tenantId: tenant.id, name: "Sam Rivera", role: "Grip", w9OnFile: true } });

  // Jordan: $1,500 by ACH + $800 by card in 2026, $900 in 2025, one unpaid.
  await crewInvoice({ tenant, project, template }, jordan.id, { totalPayment: 1500 }, { status: "PAID", paidAt: new Date("2026-03-02T12:00:00Z"), paymentMethod: "ACH" });
  await crewInvoice({ tenant, project, template }, jordan.id, { totalPayment: 800 }, { status: "PAID", paidAt: new Date("2026-06-02T12:00:00Z"), paymentMethod: "CARD" });
  await crewInvoice({ tenant, project, template }, jordan.id, { totalPayment: 900 }, { status: "PAID", paidAt: new Date("2025-12-31T12:00:00Z") });
  await crewInvoice({ tenant, project, template }, jordan.id, { totalPayment: 5000 }, { status: "RETURNED" });
  // Sam: over the line, W-9 on file. One paid invoice has no readable amount,
  // and one is marked paid with no date: both are named, not dropped.
  await crewInvoice({ tenant, project, template }, sam.id, { totalPayment: 2400 }, { status: "PAID", paidAt: new Date("2026-02-01T12:00:00Z") });
  await crewInvoice({ tenant, project, template }, sam.id, { role: "Grip" }, { status: "PAID", paidAt: new Date("2026-02-02T12:00:00Z") });
  await crewInvoice({ tenant, project, template }, sam.id, { totalPayment: 300 }, { status: "PAID", paidAt: null });
  await prismaUnsafe.w9Request.create({ data: { tenantId: tenant.id, personId: person.id, status: "REQUESTED" } });

  const vendor = await prismaUnsafe.vendor.create({ data: { tenantId: tenant.id, name: "Olympic Grip", w9OnFile: true, taxClassification: "LLC_PARTNERSHIP" } });
  // A corporation paid over the line is set aside, not filed for.
  const corp = await prismaUnsafe.crewMember.create({
    data: { tenantId: tenant.id, name: "Loan Out Inc", role: "DP", w9OnFile: true, taxClassification: "S_CORPORATION" },
  });
  await crewInvoice({ tenant, project, template }, corp.id, { totalPayment: 12000 }, { status: "PAID", paidAt: new Date("2026-07-01T12:00:00Z") });
  const commitment = await prismaUnsafe.vendorCommitment.create({
    data: { tenantId: tenant.id, projectId: project.id, vendorId: vendor.id, description: "Grip", status: "active" },
  });
  const po = await prismaUnsafe.purchaseOrder.create({
    data: { tenantId: tenant.id, projectId: project.id, commitmentId: commitment.id, number: "PO-1", amountCents: 900_000 },
  });
  const bill = async (number: string, amountCents: number, state: "paid" | "pending" | "voided", paidAt: Date | null) => {
    const invoice = await prismaUnsafe.vendorInvoice.create({
      data: { tenantId: tenant.id, purchaseOrderId: po.id, vendorId: vendor.id, invoiceNumber: number, invoiceDate: new Date("2026-04-01T00:00:00Z"), amountCents },
    });
    await prismaUnsafe.vendorPaymentStatus.create({ data: { tenantId: tenant.id, vendorInvoiceId: invoice.id, state, paidAt } });
  };
  await bill("INV-1", 300_000, "paid", new Date("2026-04-10T00:00:00Z"));
  await bill("INV-2", 700_000, "pending", null);
  await bill("INV-3", 400_000, "voided", null);
  // A second vendor, paid over the line, with a W-9 asked for but not back.
  const lens = await prismaUnsafe.vendor.create({ data: { tenantId: tenant.id, name: "Lens House" } });
  const lensInvoice = await prismaUnsafe.vendorInvoice.create({
    data: { tenantId: tenant.id, purchaseOrderId: po.id, vendorId: lens.id, invoiceNumber: "LH-1", invoiceDate: new Date("2026-04-01T00:00:00Z"), amountCents: 250_000 },
  });
  await prismaUnsafe.vendorPaymentStatus.create({ data: { tenantId: tenant.id, vendorInvoiceId: lensInvoice.id, state: "paid", paidAt: new Date("2026-04-12T00:00:00Z") } });
  await prismaUnsafe.w9Request.create({ data: { tenantId: tenant.id, vendorId: lens.id, status: "REQUESTED" } });

  // Another workspace's paid crew never shows up.
  const otherCrew = await prismaUnsafe.crewMember.create({ data: { tenantId: other.tenant.id, name: "Other Crew", role: "PA" } });
  await crewInvoice(other, otherCrew.id, { totalPayment: 9000 }, { status: "PAID", paidAt: new Date("2026-05-01T12:00:00Z") });

  const report = await withTenant({ tenantId: tenant.id }, () => load1099Report(2026));
  assert.equal(report.thresholdCents, 200_000);
  assert.deepEqual(
    report.rows.map((row) => [row.payeeType, row.payeeName, row.reportableCents, row.cardOrAppCents, row.paymentCount, row.overThreshold, row.corporate, row.w9]),
    [
      ["crew", "Loan Out Inc", 1_200_000, 0, 1, true, true, "on_file"],
      ["vendor", "Olympic Grip", 300_000, 0, 1, true, false, "on_file"],
      ["vendor", "Lens House", 250_000, 0, 1, true, false, "requested"],
      ["crew", "Sam Rivera", 240_000, 0, 1, true, false, "on_file"],
      ["crew", "Jordan Lee", 150_000, 80_000, 2, false, false, "requested"],
    ],
  );
  assert.deepEqual(
    report.unreadable.map((item) => [item.payeeName, item.reason]).sort(),
    [
      ["Sam Rivera", "Crew invoice marked paid with no paid date"],
      ["Sam Rivera", "Paid crew invoice with no readable amount"],
    ],
  );
  assert.equal(report.reportableCount, 3, "the S corporation is set aside");
  assert.equal(report.corporateCount, 1);
  assert.equal(report.missingW9Count, 1, "Lens House's W-9 is only requested");

  const lastYear = await withTenant({ tenantId: tenant.id }, () => load1099Report(2025));
  assert.equal(lastYear.thresholdCents, 60_000);
  assert.deepEqual(lastYear.rows.map((row) => [row.payeeName, row.reportableCents, row.overThreshold]), [["Jordan Lee", 90_000, true]]);
  assert.equal(lastYear.missingW9Count, 1, "Jordan's W-9 is only requested");
});
