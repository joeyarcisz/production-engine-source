/**
 * Outgoing webhooks and Slack (lib/webhooks.ts).
 *
 * The pure half pins the contract a receiver depends on: the signature a
 * Zapier or n8n step can verify, the URLs we refuse to call, and the two body
 * shapes. The database half pins the outbox: rows queued only for the right
 * tenant's subscribed destinations, queued in the same transaction as a real
 * money change, sent once, retried on the published schedule, and given up on
 * loudly.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";
import {
  MAX_ATTEMPTS,
  RETRY_DELAYS_MS,
  buildRequest,
  signWebhookBody,
  verifyWebhookSignature,
  webhookUrlProblem,
} from "../../lib/webhooks";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

test("a receiver can verify a signed body and reject a tampered or stale one", () => {
  const secret = "whsec_test";
  const body = JSON.stringify({ event: "project_created", data: { projectId: "p1" } });
  const header = signWebhookBody(secret, body, 1_800_000_000);
  assert.match(header, /^t=1800000000,v1=[0-9a-f]{64}$/);

  // The exact recipe a receiver follows, written out rather than reusing our helper.
  const expected = crypto.createHmac("sha256", secret).update(`1800000000.${body}`).digest("hex");
  assert.equal(header.split("v1=")[1], expected);

  assert.equal(verifyWebhookSignature(secret, body, header, 1_800_000_060), true);
  assert.equal(verifyWebhookSignature(secret, body.replace("p1", "p2"), header, 1_800_000_060), false);
  assert.equal(verifyWebhookSignature("whsec_other", body, header, 1_800_000_060), false);
  assert.equal(verifyWebhookSignature(secret, body, header, 1_800_000_000 + 301), false, "a replay after five minutes is refused");
});

test("only public https URLs are accepted, and Slack only takes a Slack webhook", () => {
  assert.equal(webhookUrlProblem("webhook", "https://hooks.zapier.com/hooks/catch/1/abc/"), null);
  assert.equal(webhookUrlProblem("webhook", "https://n8n.example.com/webhook/pe"), null);
  assert.equal(webhookUrlProblem("slack", "https://hooks.slack.com/services/T0/B0/xyz"), null);

  for (const bad of [
    "http://hooks.zapier.com/hooks/catch/1/abc/",
    "https://localhost/hook",
    "https://127.0.0.1/hook",
    "https://10.0.0.5/hook",
    "https://192.168.1.10/hook",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/hook",
    "https://user:pass@example.com/hook",
    "not a url",
  ]) {
    assert.ok(webhookUrlProblem("webhook", bad), `${bad} must be refused`);
  }
  assert.ok(webhookUrlProblem("slack", "https://example.com/services/T0/B0/xyz"));
  assert.ok(webhookUrlProblem("slack", "https://hooks.slack.com/workflows/abc"));
});

test("a webhook gets signed JSON with the event facts; Slack gets only the sentence", () => {
  const payload = { event: "crew_bill_paid", occurredAt: "2026-09-23T12:00:00.000Z", summary: "Sam's bill was paid: $1,200.00", data: { amountCents: 120_000 } };

  const hook = buildRequest({ kind: "webhook", secret: "whsec_x" }, "del_1", payload, 1_800_000_000);
  assert.equal(hook.headers["pe-event"], "crew_bill_paid");
  assert.equal(hook.headers["pe-delivery"], "del_1");
  assert.equal(verifyWebhookSignature("whsec_x", hook.body, hook.headers["pe-signature"], 1_800_000_000), true);
  assert.deepEqual(JSON.parse(hook.body), { id: "del_1", ...payload });

  const slack = buildRequest({ kind: "slack", secret: null }, "del_2", payload, 1_800_000_000);
  assert.deepEqual(JSON.parse(slack.body), { text: payload.summary });
  assert.equal(slack.headers["pe-signature"], undefined);
});

test("the outbox queues, sends, retries and gives up per workspace", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const webhooks = await import("../../lib/webhooks");
    const { recordClientInvoicePayment } = await import("../../lib/client-invoice-payment");

    const shop = await prisma.tenant.create({ data: { slug: "wh-shop", name: "Shop" } });
    const neighbour = await prisma.tenant.create({ data: { slug: "wh-neighbour", name: "Neighbour" } });
    const asShop = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: shop.id, writable: true }, fn);
    const asNeighbour = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: neighbour.id, writable: true }, fn);

    const endpoint = (tenantId: string, name: string, events: string[], enabled = true) =>
      prisma.webhookEndpoint.create({
        data: {
          tenantId,
          name,
          kind: "webhook",
          urlEncrypted: webhooks.encryptWebhookUrl(`https://receiver.example.com/${name}`),
          urlHost: "receiver.example.com",
          secretEncrypted: webhooks.encryptSigningSecret(`whsec_${name}`),
          events,
          enabled,
        },
      });

    const invoicesHook = await asShop(() => endpoint(shop.id, "invoices", ["client_invoice_paid", "crew_bill_paid"]));
    await asShop(() => endpoint(shop.id, "projects-only", ["project_created"]));
    await asShop(() => endpoint(shop.id, "switched-off", ["client_invoice_paid"], false));
    await asNeighbour(() => endpoint(neighbour.id, "neighbour-invoices", ["client_invoice_paid"]));

    await t.test("an event is queued only for this workspace's enabled, subscribed destinations", async () => {
      const queued = await asShop(() =>
        webhooks.enqueueWebhookEvent("crew_bill_paid", { summary: "paid", data: { crewInvoiceId: "c1" } }),
      );
      assert.equal(queued, 1);
      const rows = await asShop(() => prisma.webhookDelivery.findMany({ where: { event: "crew_bill_paid" } }));
      assert.deepEqual(rows.map((row) => row.endpointId), [invoicesHook.id]);
      const leaked = await asNeighbour(() => prisma.webhookDelivery.count());
      assert.equal(leaked, 0, "the neighbour's destination must never hear about this workspace");
      await asShop(() => prisma.webhookDelivery.deleteMany({}));
    });

    await t.test("a client paying in full queues client_invoice_paid in the payment's own transaction, once", async () => {
      const invoiceId = await asShop(async () => {
        const client = await prisma.client.create({ data: { tenantId: shop.id, name: "Acme" } });
        const contact = await prisma.contact.create({ data: { tenantId: shop.id, name: "Dana", clientId: client.id } });
        const project = await prisma.project.create({ data: { tenantId: shop.id, name: "Acme spot", clientId: client.id } });
        const invoice = await prisma.clientInvoice.create({
          data: {
            tenantId: shop.id,
            number: "INV-7",
            projectId: project.id,
            contactId: contact.id,
            status: "sent",
            subtotalCents: 450_000,
            totalCents: 450_000,
            issuedAt: new Date(),
          },
        });
        return invoice.id;
      });

      const pay = (amountCents: number, key: string) =>
        asShop(() =>
          recordClientInvoicePayment({
            invoiceId,
            amountCents,
            receivedAt: new Date("2026-09-20T12:00:00Z"),
            method: "ACH",
            idempotencyKey: key,
          }),
        );

      await pay(150_000, "wh-part-1");
      assert.equal(await asShop(() => prisma.webhookDelivery.count()), 0, "a part payment is not 'paid'");

      await pay(300_000, "wh-part-2");
      const rows = await asShop(() => prisma.webhookDelivery.findMany({ where: { event: "client_invoice_paid" } }));
      assert.equal(rows.length, 1);
      const payload = rows[0].payload as { summary: string; data: Record<string, unknown> };
      assert.equal(payload.data.invoiceNumber, "INV-7");
      assert.equal(payload.data.totalCents, 450_000);
      assert.equal(payload.data.projectName, "Acme spot");
      assert.match(payload.summary, /INV-7 paid in full: \$4,500\.00 \(Acme spot\)/);

      // Replaying the same receipt is idempotent and must not announce the payment twice.
      await pay(300_000, "wh-part-2");
      assert.equal(await asShop(() => prisma.webhookDelivery.count({ where: { event: "client_invoice_paid" } })), 1);
    });

    await t.test("a delivered row is sent once with a verifiable signature", async () => {
      const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
      const ok: typeof fetch = async (url, init) => {
        calls.push({ url: String(url), headers: init?.headers as Record<string, string>, body: String(init?.body) });
        return new Response("ok", { status: 200 });
      };
      const now = new Date(Date.now() + 1000);
      const first = await asShop(() => webhooks.deliverDueWebhooks({ now, fetchImpl: ok }));
      assert.equal(first.delivered, 1);
      assert.equal(calls[0].url, "https://receiver.example.com/invoices");
      assert.equal(verifyWebhookSignature("whsec_invoices", calls[0].body, calls[0].headers["pe-signature"], Math.floor(now.getTime() / 1000)), true);

      const again = await asShop(() => webhooks.deliverDueWebhooks({ now, fetchImpl: ok }));
      assert.equal(again.attempted, 0, "a delivered row is never sent again");
      const hook = await asShop(() => prisma.webhookEndpoint.findFirst({ where: { id: invoicesHook.id } }));
      assert.ok(hook?.lastDeliveredAt);
    });

    await t.test("a failing receiver is retried on the schedule, then given up on and flagged", async () => {
      await asShop(() => webhooks.enqueueWebhookEvent("crew_bill_paid", { summary: "paid", data: {} }));
      const down: typeof fetch = async () => new Response("nope", { status: 503 });
      let clock = new Date(Date.now() + 2000);

      for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt += 1) {
        const result = await asShop(() => webhooks.deliverDueWebhooks({ now: clock, fetchImpl: down }));
        assert.equal(result.retrying, 1, `attempt ${attempt} should schedule a retry`);
        const row = await asShop(() => prisma.webhookDelivery.findFirst({ where: { event: "crew_bill_paid", status: "pending" } }));
        assert.equal(row?.attempts, attempt);
        assert.equal(row?.lastStatusCode, 503);
        assert.equal(row!.nextAttemptAt.getTime() - clock.getTime(), RETRY_DELAYS_MS[attempt - 1]);

        const early = await asShop(() => webhooks.deliverDueWebhooks({ now: new Date(row!.nextAttemptAt.getTime() - 1), fetchImpl: down }));
        assert.equal(early.attempted, 0, "nothing is sent before its retry time");
        clock = row!.nextAttemptAt;
      }

      const last = await asShop(() => webhooks.deliverDueWebhooks({ now: clock, fetchImpl: down }));
      assert.equal(last.failed, 1);
      const row = await asShop(() => prisma.webhookDelivery.findFirst({ where: { event: "crew_bill_paid", status: "failed" } }));
      assert.equal(row?.attempts, MAX_ATTEMPTS);
      assert.equal(row?.lastError, "The receiver answered 503");
      const hook = await asShop(() => prisma.webhookEndpoint.findFirst({ where: { id: invoicesHook.id } }));
      assert.ok(hook?.failingSince, "the settings card must be able to say this destination is failing");
    });

    await t.test("a redirect is not followed and counts as a failure", async () => {
      await asShop(() => prisma.webhookDelivery.deleteMany({}));
      await asShop(() => webhooks.enqueueWebhookEvent("client_invoice_paid", { summary: "paid", data: {} }));
      const redirect: typeof fetch = async (_url, init) => {
        assert.equal(init?.redirect, "manual");
        return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } });
      };
      const result = await asShop(() => webhooks.deliverDueWebhooks({ now: new Date(Date.now() + 3000), fetchImpl: redirect }));
      assert.equal(result.retrying, 1);
      const row = await asShop(() => prisma.webhookDelivery.findFirst());
      assert.match(row?.lastError ?? "", /redirect/);
    });
  } finally {
    await db.stop();
  }
});
