/**
 * Collecting a deposit: the rules, and the money actually landing.
 *
 * Two halves. The first is pure and always runs: who may pay a link, and what
 * a connected Stripe account is allowed to be trusted for. The second needs a
 * database and drives a real Connect webhook payload through
 * `processConnectEvent` against the live migrations, because the claims worth
 * pinning are all about rows: a receipt filed once, a funding status flipped,
 * and a forged invoice id from a neighbouring workspace going nowhere.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";
import {
  paymentAccountStatus,
  readStripeAccountFacts,
} from "../../lib/billing/connect-status";
import {
  canMintPayLink,
  decidePayLink,
  payLinkUrl,
  type PayLinkInvoiceFacts,
} from "../../lib/client-invoice-pay-link";

const READY = {
  chargesEnabled: true,
  payoutsEnabled: true,
  detailsSubmitted: true,
  disabledReason: null,
};

function invoice(overrides: Partial<PayLinkInvoiceFacts> = {}): PayLinkInvoiceFacts {
  return {
    status: "sent",
    totalCents: 500_000,
    paidCents: 0,
    payToken: "a".repeat(64),
    payTokenExpiresAt: null,
    payTokenRevokedAt: null,
    ...overrides,
  };
}

test("a connected account is only 'ready' when Stripe says charges work", async (t) => {
  await t.test("no row at all is a deliberate state, not an error", () => {
    const status = paymentAccountStatus(null);
    assert.equal(status.state, "not_connected");
    assert.equal(status.ready, false);
    assert.ok(status.nextStep);
  });

  await t.test("finishing onboarding is NOT the same as being able to charge", () => {
    // The bug this pins: Stripe returns details_submitted the moment the forms
    // are done and verifies afterwards. Treating that as ready shows a client
    // a Pay button their production company cannot honour.
    const status = paymentAccountStatus({
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: true,
      disabledReason: null,
    });
    assert.equal(status.state, "pending_verification");
    assert.equal(status.ready, false);
  });

  await t.test("a stated disabled_reason outranks how far the forms got", () => {
    const status = paymentAccountStatus({
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: true,
      disabledReason: "requirements.past_due",
    });
    assert.equal(status.state, "restricted");
    assert.match(status.summary, /requirements\.past_due/);
  });

  await t.test("charges without payouts still takes the money", () => {
    const status = paymentAccountStatus({ ...READY, payoutsEnabled: false });
    assert.equal(status.state, "ready");
    assert.equal(status.ready, true);
    assert.equal(status.payoutsReady, false);
  });

  await t.test("absent Stripe flags read false, never true", () => {
    const facts = readStripeAccountFacts({});
    assert.deepEqual(facts, {
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
      disabledReason: null,
    });
    // Stripe sends "" for no reason at all; that is not a reason.
    assert.equal(
      readStripeAccountFacts({ requirements: { disabled_reason: "" } }).disabledReason,
      null,
    );
  });
});

test("a pay link decides one way for every surface that asks", async (t) => {
  await t.test("an issued invoice on a ready account is payable for the balance", () => {
    const decision = decidePayLink(invoice({ paidCents: 200_000 }), true);
    assert.equal(decision.payable, true);
    assert.equal(decision.payable && decision.amountDueCents, 300_000);
  });

  await t.test("a revoked link outranks every other state", () => {
    const decision = decidePayLink(
      invoice({ payTokenRevokedAt: new Date("2026-01-01") }),
      true,
    );
    assert.equal(decision.payable, false);
    assert.equal(decision.payable === false && decision.reason, "revoked");
  });

  await t.test("a settled invoice reads as settled, not as expired", () => {
    // Ordering matters: telling a client who paid in full that their link
    // lapsed invites a second payment attempt.
    const decision = decidePayLink(
      invoice({
        paidCents: 500_000,
        payTokenExpiresAt: new Date("2020-01-01"),
      }),
      true,
    );
    assert.equal(decision.payable === false && decision.reason, "settled");
  });

  await t.test("a draft is refused because the ledger would refuse the money", () => {
    const decision = decidePayLink(invoice({ status: "draft" }), true);
    assert.equal(decision.payable === false && decision.reason, "not_issued");
  });

  await t.test("an expired link is refused", () => {
    const decision = decidePayLink(
      invoice({ payTokenExpiresAt: new Date("2020-01-01") }),
      true,
    );
    assert.equal(decision.payable === false && decision.reason, "expired");
  });

  await t.test("an unready Stripe account refuses without exposing why", () => {
    const decision = decidePayLink(invoice(), false);
    assert.equal(decision.payable === false && decision.reason, "account_not_ready");
    // The client is never told the company has not finished connecting Stripe.
    assert.equal(
      decision.payable === false && /stripe|connect|account/i.test(decision.clientMessage),
      false,
    );
  });

  await t.test("overdue is still payable: that is the whole point of chasing it", () => {
    assert.equal(decidePayLink(invoice({ status: "overdue" }), true).payable, true);
  });

  await t.test("minting refuses a draft, a void and a settled invoice", () => {
    assert.equal(canMintPayLink({ status: "draft", totalCents: 100, paidCents: 0 }).ok, false);
    assert.equal(canMintPayLink({ status: "void", totalCents: 100, paidCents: 0 }).ok, false);
    assert.equal(canMintPayLink({ status: "sent", totalCents: 100, paidCents: 100 }).ok, false);
    assert.equal(canMintPayLink({ status: "sent", totalCents: 100, paidCents: 0 }).ok, true);
  });

  await t.test("the public URL never doubles its slash", () => {
    assert.equal(payLinkUrl("https://x.test/", "abc"), "https://x.test/invoice/abc");
    assert.equal(payLinkUrl("https://x.test", "abc"), "https://x.test/invoice/abc");
  });
});

test("a cleared card lands in the ledger exactly once", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { processConnectEvent } = await import("../../lib/billing/connect-webhook");
    const { summarizeInvoicePayments } = await import("../../lib/client-invoice-payment");

    const payer = await prisma.tenant.create({
      data: { slug: "dep-payer", name: "Payer Co" },
    });
    const neighbour = await prisma.tenant.create({
      data: { slug: "dep-neighbour", name: "Neighbour Co" },
    });
    const asPayer = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: payer.id }, fn);

    const ACCOUNT = "acct_testdeposit01";
    await asPayer(() =>
      prisma.tenantPaymentAccount.create({
        data: {
          tenantId: payer.id,
          stripeAccountId: ACCOUNT,
          chargesEnabled: true,
          payoutsEnabled: true,
          detailsSubmitted: true,
        },
      }),
    );

    const { project, invoiceId } = await asPayer(async () => {
      const client = await prisma.client.create({
        data: { tenantId: payer.id, name: "Acme" },
      });
      const contact = await prisma.contact.create({
        data: { tenantId: payer.id, name: "Dana Buyer", clientId: client.id },
      });
      const proj = await prisma.project.create({
        data: { tenantId: payer.id, name: "Acme spot", clientId: client.id },
      });
      const inv = await prisma.clientInvoice.create({
        data: {
          tenantId: payer.id,
          number: "INV-1",
          projectId: proj.id,
          contactId: contact.id,
          status: "sent",
          subtotalCents: 500_000,
          totalCents: 500_000,
          isDeposit: true,
          issuedAt: new Date(),
        },
      });
      return { project: proj, invoiceId: inv.id };
    });

    const sessionEvent = (overrides: Record<string, unknown> = {}) => ({
      id: "evt_deposit_1",
      type: "checkout.session.completed",
      account: ACCOUNT,
      created: Math.floor(new Date("2026-09-01T12:00:00Z").getTime() / 1000),
      data: {
        object: {
          id: "cs_test_1",
          payment_status: "paid",
          amount_total: 500_000,
          payment_intent: "pi_test_1",
          metadata: {
            productionEngineInvoiceId: invoiceId,
            productionEngineTenantId: payer.id,
          },
          ...overrides,
        },
      },
    });

    await t.test("the receipt files, the invoice settles, the deposit is marked", async () => {
      const result = await processConnectEvent(sessionEvent());
      assert.equal(result.handled, true);

      const [payments, inv, funding] = await asPayer(() =>
        Promise.all([
          prisma.clientInvoicePayment.findMany({ where: { invoiceId } }),
          prisma.clientInvoice.findFirst({ where: { id: invoiceId } }),
          prisma.fundingStatus.findFirst({ where: { projectId: project.id } }),
        ]),
      );

      assert.equal(payments.length, 1);
      assert.equal(payments[0].amountCents, 500_000);
      assert.equal(payments[0].method, "CARD");
      assert.equal(inv?.status, "paid");
      assert.equal(inv?.stripePaymentIntentId, "pi_test_1");
      // The checkbox that used to be ticked by hand is now a consequence.
      assert.equal(funding?.depositReceived, true);
      assert.equal(funding?.depositAmountCents, 500_000);
    });

    await t.test("a Stripe retry of the same event changes nothing", async () => {
      const replay = await processConnectEvent(sessionEvent());
      assert.equal(replay.duplicate, true);
      const payments = await asPayer(() =>
        prisma.clientInvoicePayment.findMany({ where: { invoiceId } }),
      );
      assert.equal(payments.length, 1);
    });

    await t.test("a second session for the same invoice cannot double-charge it", async () => {
      // Different event AND different session id, so neither the event dedupe
      // nor the payment idempotency key catches it. What stops the money going
      // in twice is the overpayment guard inside recordClientInvoicePayment,
      // reached through the same door a producer's manual entry uses.
      const second = await processConnectEvent({
        ...sessionEvent({ id: "cs_test_2" }),
        id: "evt_deposit_2",
      });
      assert.equal(second.handled, false);
      assert.equal(second.reason, "overpayment");
      const payments = await asPayer(() =>
        prisma.clientInvoicePayment.findMany({ where: { invoiceId } }),
      );
      assert.equal(payments.length, 1);
      assert.equal(
        summarizeInvoicePayments(500_000, payments).receivedCents,
        500_000,
      );
    });

    await t.test("forged metadata naming another workspace's invoice is inert", async () => {
      // The neighbour's invoice, referenced from a session on the payer's
      // connected account. The tenant comes from the ACCOUNT, and the invoice
      // read then happens inside that tenant's scope, so this resolves to
      // nothing rather than filing a stranger's money.
      const neighbourInvoiceId = await withTenant({ tenantId: neighbour.id }, async () => {
        const client = await prisma.client.create({
          data: { tenantId: neighbour.id, name: "Other" },
        });
        const contact = await prisma.contact.create({
          data: { tenantId: neighbour.id, name: "Other Buyer", clientId: client.id },
        });
        const proj = await prisma.project.create({
          data: { tenantId: neighbour.id, name: "Other spot", clientId: client.id },
        });
        const inv = await prisma.clientInvoice.create({
          data: {
            tenantId: neighbour.id,
            number: "INV-N1",
            projectId: proj.id,
            contactId: contact.id,
            status: "sent",
            subtotalCents: 900_000,
            totalCents: 900_000,
            issuedAt: new Date(),
          },
        });
        return inv.id;
      });

      const result = await processConnectEvent({
        id: "evt_deposit_forged",
        type: "checkout.session.completed",
        account: ACCOUNT,
        data: {
          object: {
            id: "cs_test_forged",
            payment_status: "paid",
            amount_total: 900_000,
            metadata: { productionEngineInvoiceId: neighbourInvoiceId },
          },
        },
      });

      assert.equal(result.handled, false);
      assert.equal(result.reason, "invoice_not_in_tenant");
      const payments = await withTenant({ tenantId: neighbour.id }, () =>
        prisma.clientInvoicePayment.findMany({ where: { invoiceId: neighbourInvoiceId } }),
      );
      assert.equal(payments.length, 0);
    });

    await t.test("an unpaid completed session books nothing", async () => {
      const result = await processConnectEvent({
        id: "evt_deposit_unpaid",
        type: "checkout.session.completed",
        account: ACCOUNT,
        data: {
          object: {
            id: "cs_test_unpaid",
            payment_status: "unpaid",
            amount_total: 100_000,
            metadata: { productionEngineInvoiceId: invoiceId },
          },
        },
      });
      assert.equal(result.handled, false);
      assert.equal(result.reason, "not_paid");
    });

    await t.test("an event for an account nobody has connected is dropped", async () => {
      const result = await processConnectEvent({
        id: "evt_deposit_unknown",
        type: "account.updated",
        account: "acct_neverseen",
        data: { object: { charges_enabled: true } },
      });
      assert.equal(result.handled, false);
      assert.equal(result.reason, "unknown_account");
    });

    await t.test("account.updated mirrors Stripe onto the row the product gates on", async () => {
      await processConnectEvent({
        id: "evt_account_restricted",
        type: "account.updated",
        account: ACCOUNT,
        data: {
          object: {
            charges_enabled: false,
            payouts_enabled: false,
            details_submitted: true,
            requirements: { disabled_reason: "requirements.past_due" },
          },
        },
      });
      const row = await asPayer(() => prisma.tenantPaymentAccount.findFirst());
      assert.equal(row?.chargesEnabled, false);
      assert.equal(row?.disabledReason, "requirements.past_due");
      assert.ok(row?.statusSyncedAt);
    });
  } finally {
    await db.stop();
  }
});
