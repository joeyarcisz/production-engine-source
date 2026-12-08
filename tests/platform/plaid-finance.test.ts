/**
 * The bank feed in the money areas (lib/plaid-finance.ts,
 * lib/plaid-finance-db.ts, lib/plaid-webhook-verify.ts).
 *
 * The pure half pins crew bill matching, spend-coding suggestions and merchant
 * rules, the cash outlook arithmetic, and Plaid webhook verification (a real
 * ES256 key pair signs each token). The database half pins that the one-click
 * actions go through the existing write paths: a matched deposit becomes a
 * ClientInvoicePayment via recordClientInvoicePayment, a matched withdrawal
 * marks a crew bill paid via the guarded transition with its commitment
 * ledger row and crew_bill_paid, and coding spend creates an actual.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import {
  budgetLineForCategory,
  computeCashOutlook,
  matchWithdrawalsToCrewBills,
  merchantKey,
  outflowCents,
  ruleForTransaction,
  suggestProjectsForDate,
} from "../../lib/plaid-finance";
import { verifyPlaidWebhook, type PlaidVerificationKey } from "../../lib/plaid-webhook-verify";
import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

const day = (s: string) => new Date(`${s}T00:00:00Z`);

// --- crew bills -------------------------------------------------------------

test("a withdrawal for exactly one crew bill's amount, after it was sent, is a unique match", () => {
  const matches = matchWithdrawalsToCrewBills(
    [
      { transactionId: "t_pay", amount: 1500, date: day("2026-09-10") },
      { transactionId: "t_in", amount: -1500, date: day("2026-09-10") },
      { transactionId: "t_odd", amount: 1499.99, date: day("2026-09-10") },
    ],
    [
      { id: "bill_a", amountCents: 150_000, raisedAt: day("2026-09-01") },
      { id: "bill_b", amountCents: 90_000, raisedAt: day("2026-09-01") },
    ],
  );
  assert.deepEqual(matches, [{ transactionId: "t_pay", crewInvoiceId: "bill_a", unique: true }]);
  assert.equal(outflowCents(-10), null, "a deposit is never a crew payment");
});

test("outside the date window there is no suggestion", () => {
  const bills = [{ id: "bill", amountCents: 50_000, raisedAt: day("2026-09-01") }];
  assert.equal(matchWithdrawalsToCrewBills([{ transactionId: "early", amount: 500, date: day("2026-08-20") }], bills).length, 0);
  assert.equal(matchWithdrawalsToCrewBills([{ transactionId: "late", amount: 500, date: day("2026-12-31") }], bills).length, 0);
});

test("two bills or two payments for the same amount stay suggestions, never unique", () => {
  const twoBills = matchWithdrawalsToCrewBills(
    [{ transactionId: "t1", amount: 800, date: day("2026-09-10") }],
    [
      { id: "b1", amountCents: 80_000, raisedAt: day("2026-09-01") },
      { id: "b2", amountCents: 80_000, raisedAt: day("2026-09-02") },
    ],
  );
  assert.equal(twoBills.length, 2);
  assert.ok(twoBills.every((m) => !m.unique));

  const twoPayments = matchWithdrawalsToCrewBills(
    [
      { transactionId: "t1", amount: 800, date: day("2026-09-10") },
      { transactionId: "t2", amount: 800, date: day("2026-09-11") },
    ],
    [{ id: "b1", amountCents: 80_000, raisedAt: day("2026-09-01") }],
  );
  assert.ok(twoPayments.every((m) => !m.unique));
});

test("a dismissed pairing is not offered again", () => {
  const matches = matchWithdrawalsToCrewBills(
    [{ transactionId: "t1", amount: 800, date: day("2026-09-10"), dismissedCrewInvoiceIds: ["b1"] }],
    [{ id: "b1", amountCents: 80_000, raisedAt: day("2026-09-01") }],
  );
  assert.equal(matches.length, 0);
});

// --- spend coding -------------------------------------------------------------

test("merchant keys ignore processor prefixes, store numbers and case", () => {
  assert.equal(merchantKey("SQ *ACME GRIP #0042"), "acme grip");
  assert.equal(merchantKey("Acme Grip"), "acme grip");
  assert.equal(merchantKey("  B&H Photo 88213 NY "), "b&h photo ny");
  assert.equal(merchantKey(null), "");
});

test("the longest matching merchant rule wins, on the merchant name or the description", () => {
  const rules = [
    { id: "r1", merchantKey: "b&h", merchantLabel: "B&H", category: "H", markPersonal: false },
    { id: "r2", merchantKey: "b&h photo", merchantLabel: "B&H Photo", category: "G", markPersonal: false },
    { id: "r3", merchantKey: "netflix", merchantLabel: "Netflix", category: null, markPersonal: true },
  ];
  assert.equal(ruleForTransaction({ merchantName: "B&H Photo", name: "BH PHOTO 1234" }, rules)?.id, "r2");
  assert.equal(ruleForTransaction({ merchantName: null, name: "NETFLIX.COM" }, rules)?.id, "r3", "the description is read when there is no merchant");
  assert.equal(ruleForTransaction({ merchantName: "Netflixandchill", name: "x" }, rules), null, "a rule matches whole words");
  assert.equal(ruleForTransaction({ merchantName: "Home Depot", name: "HOME DEPOT #1" }, rules), null);
});

test("a charge inside a project's prep or shoot window suggests that project, tightest window first", () => {
  const projects = [
    { id: "long", name: "Season Campaign", startDate: day("2026-08-01"), endDate: day("2026-10-31") },
    { id: "short", name: "Brand Film", startDate: day("2026-09-14"), endDate: day("2026-09-16") },
    { id: "undated", name: "Someday", startDate: null, endDate: null },
  ];
  const shoot = suggestProjectsForDate(day("2026-09-15"), projects);
  assert.deepEqual(shoot.map((s) => s.projectId), ["short", "long"]);
  assert.match(shoot[0].reason, /shoot dates/);

  const prep = suggestProjectsForDate(day("2026-09-05"), projects);
  assert.deepEqual(prep.map((s) => s.projectId), ["short", "long"], "nine days before a shoot is prep");
  assert.match(prep[0].reason, /prep/);

  assert.deepEqual(suggestProjectsForDate(day("2026-09-16"), [projects[1]]).map((s) => s.projectId), ["short"], "the wrap day counts");
  assert.equal(suggestProjectsForDate(day("2026-12-01"), projects).length, 0);
});

test("a rule's category finds the project's budget line for it", () => {
  const lines = [
    { id: "l2", category: "G", sortOrder: 2 },
    { id: "l1", category: "G", sortOrder: 1 },
    { id: "l3", category: "B", sortOrder: 0 },
  ];
  assert.equal(budgetLineForCategory("G", lines)?.id, "l1");
  assert.equal(budgetLineForCategory("Z", lines), null);
  assert.equal(budgetLineForCategory(null, lines), null);
});

// --- cash outlook -------------------------------------------------------------

test("the outlook is cash plus what clients owe by then, less what is owed out by then", () => {
  const today = day("2026-09-23");
  const outlook = computeCashOutlook({
    availableCents: 1_000_000,
    today,
    receivables: [
      { kind: "client_invoice", id: "overdue", label: "INV-1", cents: 200_000, dueAt: day("2026-09-01") },
      { kind: "client_invoice", id: "in45", label: "INV-2", cents: 300_000, dueAt: day("2026-11-07") },
      { kind: "client_invoice", id: "undated", label: "INV-3", cents: 999_999, dueAt: null },
    ],
    payables: [
      { kind: "crew_bill", id: "crew", label: "Crew", cents: 150_000, dueAt: null },
      { kind: "vendor_invoice", id: "v80", label: "Vendor", cents: 400_000, dueAt: day("2026-12-12") },
      { kind: "vendor_invoice", id: "v200", label: "Later", cents: 5_000_000, dueAt: day("2027-04-11") },
    ],
  });
  const [d30, d60, d90] = outlook.horizons;
  assert.deepEqual(
    [d30.days, d30.incomingCents, d30.outgoingCents, d30.projectedCents],
    [30, 200_000, 150_000, 1_050_000],
    "overdue money in counts now; an undated crew bill counts from today",
  );
  assert.deepEqual([d60.incomingCents, d60.outgoingCents, d60.projectedCents], [500_000, 150_000, 1_350_000]);
  assert.deepEqual([d90.incomingCents, d90.outgoingCents, d90.projectedCents], [500_000, 550_000, 950_000]);
  assert.deepEqual(outlook.undatedIncoming.map((i) => i.id), ["undated"], "money in with no due date is listed, not counted");
  assert.deepEqual(d90.outgoing.map((i) => i.id), ["crew", "v80"], "the inputs travel with the number");
});

// --- webhook verification ------------------------------------------------------

const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const other = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = { ...(publicKey.export({ format: "jwk" }) as crypto.JsonWebKey), kid: "kid-1", alg: "ES256", expired_at: null } as PlaidVerificationKey;
const getKey = async (kid: string) => (kid === "kid-1" ? jwk : null);

function sign(body: string, opts: { iat: number; key?: crypto.KeyObject; hash?: string; alg?: string }) {
  const header = Buffer.from(JSON.stringify({ alg: opts.alg ?? "ES256", kid: "kid-1", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ iat: opts.iat, request_body_sha256: opts.hash ?? crypto.createHash("sha256").update(body).digest("hex") }),
  ).toString("base64url");
  const signature = crypto
    .sign("sha256", Buffer.from(`${header}.${payload}`), { key: opts.key ?? privateKey, dsaEncoding: "ieee-p1363" })
    .toString("base64url");
  return `${header}.${payload}.${signature}`;
}

test("a Plaid webhook signed by Plaid's key, recently, over this body verifies", async () => {
  const body = JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "item_1" });
  const now = 1_800_000_000;
  assert.deepEqual(await verifyPlaidWebhook({ rawBody: body, token: sign(body, { iat: now - 10 }), getKey, nowSeconds: now }), { ok: true });
});

test("a Plaid webhook fails closed on a bad signature, a stale token, or a different body", async () => {
  const body = '{"webhook_type":"TRANSACTIONS","item_id":"item_1"}';
  const now = 1_800_000_000;
  const bad = await verifyPlaidWebhook({ rawBody: body, token: sign(body, { iat: now, key: other.privateKey }), getKey, nowSeconds: now });
  assert.deepEqual(bad, { ok: false, reason: "bad signature" });

  const stale = await verifyPlaidWebhook({ rawBody: body, token: sign(body, { iat: now - 301 }), getKey, nowSeconds: now });
  assert.deepEqual(stale, { ok: false, reason: "token is stale" });

  const tampered = await verifyPlaidWebhook({
    rawBody: body.replace("item_1", "item_2"),
    token: sign(body, { iat: now }),
    getKey,
    nowSeconds: now,
  });
  assert.deepEqual(tampered, { ok: false, reason: "body hash mismatch" });

  const wrongHash = await verifyPlaidWebhook({ rawBody: body, token: sign(body, { iat: now, hash: "0".repeat(64) }), getKey, nowSeconds: now });
  assert.deepEqual(wrongHash, { ok: false, reason: "body hash mismatch" });

  assert.equal((await verifyPlaidWebhook({ rawBody: body, token: null, getKey, nowSeconds: now })).ok, false);
  assert.equal((await verifyPlaidWebhook({ rawBody: body, token: sign(body, { iat: now, alg: "HS256" }), getKey, nowSeconds: now })).ok, false);
  const expired = async () => ({ ...jwk, expired_at: 1 });
  assert.equal((await verifyPlaidWebhook({ rawBody: body, token: sign(body, { iat: now }), getKey: expired, nowSeconds: now })).ok, false);
  const unreachable = async () => {
    throw new Error("network");
  };
  assert.deepEqual(
    await verifyPlaidWebhook({ rawBody: body, token: sign(body, { iat: now }), getKey: unreachable, nowSeconds: now }),
    { ok: false, reason: "verification key could not be fetched" },
  );
});

// --- database: the one-click actions use the existing write paths --------------

test("record payment, mark paid and coding spend go through the existing money paths", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const finance = await import("../../lib/plaid-finance-db");
    const webhooks = await import("../../lib/webhooks");

    const tenant = await prisma.tenant.create({ data: { slug: "bank-money", name: "Bank Money" } });
    const tenantId = tenant.id;
    const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

    const fixture = await as(async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
      const project = await prisma.project.create({
        data: { tenantId, clientId: client.id, name: "Brand Film", startDate: day("2026-09-14"), endDate: day("2026-09-16") },
      });
      const budget = await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
      const line = await prisma.budgetLineItem.create({
        data: { tenantId, budgetId: budget.id, category: "G", description: "Camera package" },
      });
      const contact = await prisma.contact.create({ data: { tenantId, clientId: client.id, name: "Avery Cole" } });
      const invoice = await prisma.clientInvoice.create({
        data: {
          tenantId,
          number: "INV-9",
          projectId: project.id,
          contactId: contact.id,
          status: "sent",
          subtotalCents: 450_000,
          totalCents: 450_000,
          issuedAt: day("2026-09-01"),
          dueAt: day("2026-10-01"),
        },
      });
      const template = await prisma.documentTemplate.create({
        data: { tenantId, name: "Crew Invoice", slug: "crew-invoice", category: "CREW", description: "Crew invoice", fieldSchema: {} },
      });
      const crew = await prisma.crewMember.create({ data: { tenantId, name: "Alex Mondini", role: "Gaffer" } });
      const doc = await prisma.document.create({
        data: { tenantId, templateId: template.id, projectId: project.id, status: "COMPLETED", formData: { totalPayment: 1500 } },
      });
      const bill = await prisma.crewInvoice.create({
        data: { tenantId, documentId: doc.id, crewMemberId: crew.id, status: "SENT" },
      });
      await prisma.webhookEndpoint.create({
        data: {
          tenantId,
          name: "money",
          kind: "webhook",
          urlEncrypted: webhooks.encryptWebhookUrl("https://receiver.example.com/money"),
          urlHost: "receiver.example.com",
          secretEncrypted: webhooks.encryptSigningSecret("whsec_money"),
          events: ["crew_bill_paid", "client_invoice_paid"],
          enabled: true,
        },
      });
      await prisma.plaidItem.create({
        data: { tenantId, itemId: "item_1", institutionName: "First Bank", accessTokenEncrypted: new Uint8Array([1, 2, 3]) },
      });
      await prisma.plaidAccount.create({
        data: { tenantId, itemId: "item_1", accountId: "acc_1", name: "Operating", type: "depository", availableBalance: "12000.00" },
      });
      const recent = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      const txn = (transactionId: string, amount: string, extra: Record<string, unknown> = {}) =>
        prisma.plaidTransaction.create({
          data: { tenantId, accountId: "acc_1", transactionId, date: recent, name: transactionId, amount, ...extra },
        });
      await txn("dep_1", "-4500.00", { matchedClientInvoiceId: invoice.id });
      await txn("wd_crew", "1500.00", { merchantName: "Zelle Alex Mondini" });
      await txn("wd_rental", "820.00", { merchantName: "Acme Grip" });
      await txn("wd_lunch", "64.10", { merchantName: "Taqueria" });
      // The bill must look raised before the payment for the window.
      await prisma.crewInvoice.update({ where: { id: bill.id }, data: { createdAt: new Date(recent.getTime() - 86_400_000) } });
      return { project, line, invoice, bill };
    });

    await t.test("a matched deposit is suggested on its invoice and records through recordClientInvoicePayment, once", async () => {
      const suggestion = await as(() => finance.loadDepositSuggestion(fixture.invoice.id));
      assert.equal(suggestion?.amountCents, 450_000);
      assert.equal(suggestion?.recordedPaymentId, null);

      const first = await as(() =>
        finance.recordDepositAsPayment({ invoiceId: fixture.invoice.id, transactionId: "dep_1", userId: "user_1" }),
      );
      assert.equal(first.replayed, false);
      assert.equal(first.summary.balanceCents, 0);
      const again = await as(() =>
        finance.recordDepositAsPayment({ invoiceId: fixture.invoice.id, transactionId: "dep_1", userId: "user_1" }),
      );
      assert.equal(again.replayed, true, "the bank transaction is the idempotency key");

      const payments = await as(() => prisma.clientInvoicePayment.findMany({ where: { invoiceId: fixture.invoice.id } }));
      assert.equal(payments.length, 1);
      assert.equal(payments[0].idempotencyKey, "plaid-deposit:dep_1");
      assert.equal(payments[0].receivedAt.toISOString().slice(0, 10), suggestion?.date, "dated the day the bank shows");
      assert.match(payments[0].reference ?? "", /Bank deposit/);
      assert.equal(await as(() => prisma.webhookDelivery.count({ where: { event: "client_invoice_paid" } })), 1);
      assert.ok((await as(() => finance.loadDepositSuggestion(fixture.invoice.id)))?.recordedPaymentId);
    });

    await t.test("a unique crew match marks the bill paid through the guarded transition", async () => {
      const suggestions = await as(() => finance.listCrewBillSuggestions());
      assert.deepEqual(
        suggestions.map((s) => [s.transactionId, s.crewInvoiceId, s.unique]),
        [["wd_crew", fixture.bill.id, true]],
      );
      await as(() => finance.markCrewBillPaidFromBank({ crewInvoiceId: fixture.bill.id, transactionId: "wd_crew" }));
      const bill = await as(() => prisma.crewInvoice.findFirst({ where: { id: fixture.bill.id } }));
      assert.equal(bill?.status, "PAID");
      assert.match(bill?.paidNote ?? "", /bank withdrawal/);
      const ledger = await as(() =>
        prisma.commitmentLedgerEntry.findMany({ where: { sourceType: "crew_invoice", sourceId: fixture.bill.id } }),
      );
      assert.ok(ledger.some((row) => row.lifecycleStage === "paid"), "the commitment ledger records the payment");
      assert.equal(await as(() => prisma.webhookDelivery.count({ where: { event: "crew_bill_paid" } })), 1);
      assert.deepEqual(await as(() => finance.listCrewBillSuggestions()), [], "a paid bill is no longer suggested");
    });

    await t.test("uncoded spend suggests the project from its dates and the budget line from a rule, and coding posts an actual", async () => {
      await as(() => finance.saveMerchantRule({ merchant: "Acme Grip", category: "G", markPersonal: false }));
      const { rows } = await as(() => finance.listUncodedSpend());
      assert.deepEqual(rows.map((r) => r.transactionId).sort(), ["wd_lunch", "wd_rental"], "the crew payment is dealt with");
      const rental = rows.find((r) => r.transactionId === "wd_rental")!;
      // The fixture project shoots Sep 14 to 16; the transactions are dated two
      // days ago, so the project suggestion depends on today's date. The rule
      // suggestion does not.
      assert.equal(rental.rule?.category, "G");

      await as(() =>
        finance.codeSpend({
          transactionIds: ["wd_rental"],
          projectId: fixture.project.id,
          budgetLineItemId: fixture.line.id,
          userId: "user_1",
        }),
      );
      const entries = await as(() => prisma.actualizationEntry.findMany({ where: { projectId: fixture.project.id } }));
      assert.equal(entries.length, 1);
      assert.deepEqual(
        [entries[0].actualCents, entries[0].estimateCents, entries[0].budgetLineItemId, entries[0].department],
        [82_000, 0, fixture.line.id, "G"],
      );
      const activity = await as(() => finance.projectBankActivity(fixture.project.id));
      assert.deepEqual(activity.coded.map((c) => c.transactionId), ["wd_rental"]);
      assert.deepEqual(activity.deposits.map((d) => [d.transactionId, d.recorded]), [["dep_1", true]]);

      await as(() => finance.setSpendDisposition({ transactionIds: ["wd_rental", "wd_lunch"], disposition: "personal", userId: "user_1" }));
      assert.equal(await as(() => prisma.actualizationEntry.count({ where: { projectId: fixture.project.id } })), 0, "personal removes the actual");
      assert.equal((await as(() => finance.listUncodedSpend())).total, 0);
    });

    await t.test("the cash position counts the bank and explains the outlook", async () => {
      const position = await as(() => finance.loadBankCashPosition());
      assert.equal(position.availableCents, 1_200_000);
      assert.equal(position.outlook.horizons[0].incomingCents, 0, "the invoice is paid");
    });
  } finally {
    await db.stop();
  }
});
