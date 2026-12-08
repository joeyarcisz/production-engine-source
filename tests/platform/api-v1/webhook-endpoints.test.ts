/**
 * Webhook endpoints through the REST API (T204, US4, FR-014, FR-022, FR-023).
 *
 * A token with webhooks:manage registers, lists, reads, pauses, edits,
 * deletes and tests its own endpoints. It can subscribe to the seven v1
 * events only; a money event or any other UI-only event is 422. The signing
 * secret is in the first create response and nowhere else: not in the list,
 * not in a replay of the same Idempotency-Key, and not in the idempotency
 * table. Endpoints made in the app, or by another token, answer 404, and the
 * app's settings cannot widen an API endpoint past the seven events either.
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { ALL_READ_SCOPES, ALL_WRITE_SCOPES, bootApiV1, seedWorkspace } from "./harness";
import { appRouteLoader, callRoute } from "./app-routes";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

test("a token manages only its own webhook endpoints, for the seven v1 events", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, withTenant, call, makeToken, registry, resetWriteBurst } = env;
  const loader = await appRouteLoader();
  const { webhookTransport } = await import("../../../lib/webhook-transport");
  const realPost = webhookTransport.post;
  try {
    const { verifyWebhookSignature, openEndpoint, encryptWebhookUrl } = await import("../../../lib/webhooks");
    const a = await seedWorkspace(prisma, "whep-a");
    const b = await seedWorkspace(prisma, "whep-b");
    const scopes = [...ALL_READ_SCOPES, ...ALL_WRITE_SCOPES, "webhooks:manage"];
    const shade = await makeToken(a.tenant.id, a.adminUserId, "Shade", scopes);
    const zapier = await makeToken(a.tenant.id, a.adminUserId, "Zapier", scopes);
    const foreign = await makeToken(b.tenant.id, b.adminUserId, "Other workspace", scopes);
    const token = shade.token;
    const endpointSchema = registry.v1Route("getWebhookEndpoint" as never).response!;
    const createdSchema = registry.v1Route("createWebhookEndpoint" as never).response!;

    // An endpoint made in the app's settings: never visible to the API.
    const uiEndpoint = await prisma.webhookEndpoint.create({
      data: {
        tenantId: a.tenant.id,
        name: "Bookkeeper",
        kind: "webhook",
        urlEncrypted: encryptWebhookUrl("https://books.example.com/hook"),
        urlHost: "books.example.com",
        events: ["client_invoice_paid"],
      },
    });

    /* ---------------- create ---------------- */
    const body = {
      name: "Shade review sync",
      url: "https://hooks.shade.example/pe",
      events: ["deliverable_status_changed", "deliverable_version_created", "project_updated", "schedule_day_updated"],
    };
    const created = await call("POST", "/api/v1/webhook-endpoints", { token, body, headers: { "Idempotency-Key": "wh-create-1" } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.ok(createdSchema.safeParse(created.body).success, "the create response matches its strict schema");
    assert.match(created.body.secret, /^whsec_[A-Za-z0-9_-]{20,}$/);
    assert.equal(created.body.url, body.url);
    assert.deepEqual(created.body.events, body.events);
    assert.equal(created.body.enabled, true);
    const row = await prisma.webhookEndpoint.findUniqueOrThrow({ where: { id: created.body.id } });
    assert.equal(row.createdVia, "api");
    assert.equal(row.createdByCredentialId, shade.id);
    assert.equal(row.kind, "webhook");
    assert.equal(row.urlHost, "hooks.shade.example");
    const opened = openEndpoint(row);
    assert.equal(opened.url, body.url);
    assert.equal(opened.secret, created.body.secret, "the stored secret is the one returned");

    // A replay returns the endpoint without the secret, and the idempotency row never held it.
    const replay = await call("POST", "/api/v1/webhook-endpoints", { token, body, headers: { "Idempotency-Key": "wh-create-1" } });
    assert.equal(replay.status, 201);
    assert.equal(replay.headers.get("idempotent-replayed"), "true");
    assert.equal(replay.body.id, created.body.id);
    assert.equal("secret" in replay.body, false, "a replay never reveals the secret");
    assert.ok(endpointSchema.safeParse(replay.body).success);
    assert.equal(await prisma.webhookEndpoint.count({ where: { createdByCredentialId: shade.id } }), 1, "one endpoint, not two");
    const stored = await prisma.apiIdempotencyKey.findMany({ where: { credentialId: shade.id } });
    assert.equal(stored.length, 1);
    assert.ok(!JSON.stringify(stored).includes("whsec_"), "the idempotency table holds no secret");
    assert.ok(!JSON.stringify(stored).includes(created.body.secret));

    // Only the seven v1 events; the endpoint is https and public.
    await resetWriteBurst();
    const refused: [Record<string, unknown>, string][] = [
      [{ events: ["client_invoice_paid"] }, "events"],
      [{ events: ["deliverable_created", "crew_bill_paid"] }, "events"],
      [{ events: ["bank_low_balance"] }, "events"],
      [{ events: ["project_created"] }, "events"],
      [{ events: ["call_sheet_sent"] }, "events"],
      [{ events: ["estimate_accepted"] }, "events"],
      [{ events: ["not_an_event"] }, "events"],
      [{ events: [] }, "events"],
      [{ url: "http://hooks.shade.example/pe" }, "url"],
      [{ url: "https://127.0.0.1/pe" }, "url"],
      [{ url: "https://user:pw@hooks.shade.example/pe" }, "url"],
      [{ url: "https://intranet.local/pe" }, "url"],
      [{ name: "" }, "name"],
      [{ kind: "slack" }, "kind"],
      [{ secret: "whsec_mine" }, "secret"],
    ];
    for (const [change, param] of refused) {
      const res = await call("POST", "/api/v1/webhook-endpoints", { token, body: { ...body, ...change } });
      assert.equal(res.status, 422, `${JSON.stringify(change)} answered ${res.status}`);
      assert.equal(res.body.error.type, "invalid_request");
      assert.equal(res.body.error.param, param, JSON.stringify(res.body));
    }
    const money = await call("POST", "/api/v1/webhook-endpoints", { token, body: { ...body, events: ["client_invoice_paid"] } });
    assert.match(money.body.error.message, /deliverable_status_changed/, "the message lists the events that can be subscribed");
    assert.equal(await prisma.webhookEndpoint.count({ where: { tenantId: a.tenant.id } }), 2, "no refused endpoint was saved");

    /* ---------------- list and get ---------------- */
    await resetWriteBurst();
    const zapierEndpoint = await call("POST", "/api/v1/webhook-endpoints", {
      token: zapier.token,
      body: { name: "Zap", url: "https://hooks.zapier.example/1", events: ["deliverable_created"] },
    });
    assert.equal(zapierEndpoint.status, 201);

    const listed = await call("GET", "/api/v1/webhook-endpoints", { token });
    assert.equal(listed.status, 200);
    assert.ok(registry.v1Route("listWebhookEndpoints" as never).response!.safeParse(listed.body).success);
    assert.deepEqual(listed.body.data.map((row: { id: string }) => row.id), [created.body.id], "a token lists only its own endpoints");
    assert.ok(!JSON.stringify(listed.body).includes("whsec_"), "the list never carries a secret");
    const zapierListed = await call("GET", "/api/v1/webhook-endpoints", { token: zapier.token });
    assert.deepEqual(zapierListed.body.data.map((row: { id: string }) => row.id), [zapierEndpoint.body.id]);
    const foreignListed = await call("GET", "/api/v1/webhook-endpoints", { token: foreign.token });
    assert.deepEqual(foreignListed.body.data, []);

    const got = await call("GET", `/api/v1/webhook-endpoints/${created.body.id}`, { token });
    assert.equal(got.status, 200);
    assert.ok(endpointSchema.safeParse(got.body).success);
    assert.equal("secret" in got.body, false);

    // Another token's endpoint, an app-made one, and another workspace's token: all 404, for every verb.
    await resetWriteBurst();
    const hidden: [string, string, string][] = [
      [token, uiEndpoint.id, "an app-made endpoint"],
      [token, zapierEndpoint.body.id, "another token's endpoint"],
      [foreign.token, created.body.id, "another workspace's endpoint"],
    ];
    for (const [who, id, label] of hidden) {
      for (const [method, suffix, payload] of [
        ["GET", "", undefined],
        ["PATCH", "", { enabled: false }],
        ["DELETE", "", undefined],
        ["POST", "/test", undefined],
      ] as const) {
        const res = await call(method, `/api/v1/webhook-endpoints/${id}${suffix}`, { token: who, body: payload });
        assert.equal(res.status, 404, `${method} on ${label} answered ${res.status}`);
        assert.equal(res.body.error.code, "not_found");
      }
    }
    const untouched = await prisma.webhookEndpoint.findUniqueOrThrow({ where: { id: uiEndpoint.id } });
    assert.equal(untouched.enabled, true, "the app-made endpoint was not paused");

    /* ---------------- update ---------------- */
    await resetWriteBurst();
    await prisma.webhookEndpoint.update({ where: { id: created.body.id }, data: { failingSince: new Date("2026-09-01T00:00:00Z") } });
    const paused = await call("PATCH", `/api/v1/webhook-endpoints/${created.body.id}`, { token, body: { enabled: false } });
    assert.equal(paused.status, 200, JSON.stringify(paused.body));
    assert.equal(paused.body.enabled, false);
    assert.equal(paused.body.failing_since, "2026-09-01T00:00:00.000Z", "pausing keeps the failure record");
    const resumed = await call("PATCH", `/api/v1/webhook-endpoints/${created.body.id}`, { token, body: { enabled: true } });
    assert.equal(resumed.body.enabled, true);
    assert.equal(resumed.body.failing_since, null, "resuming starts with a clean slate");

    const retargeted = await call("PATCH", `/api/v1/webhook-endpoints/${created.body.id}`, {
      token,
      body: { url: "https://hooks2.shade.example/pe", events: ["deliverable_status_changed", "deliverable_status_changed"], name: "Shade v2" },
    });
    assert.equal(retargeted.status, 200, JSON.stringify(retargeted.body));
    assert.equal(retargeted.body.url, "https://hooks2.shade.example/pe");
    assert.deepEqual(retargeted.body.events, ["deliverable_status_changed"], "duplicates are dropped");
    assert.equal(retargeted.body.name, "Shade v2");
    const retargetedRow = await prisma.webhookEndpoint.findUniqueOrThrow({ where: { id: created.body.id } });
    assert.equal(openEndpoint(retargetedRow).url, "https://hooks2.shade.example/pe");
    assert.equal(retargetedRow.urlHost, "hooks2.shade.example");
    assert.equal(openEndpoint(retargetedRow).secret, created.body.secret, "a new URL keeps the secret");

    for (const [change, param] of [
      [{ events: ["client_invoice_paid"] }, "events"],
      [{ url: "http://hooks.shade.example" }, "url"],
      [{ secret: "x" }, "secret"],
    ] as const) {
      const res = await call("PATCH", `/api/v1/webhook-endpoints/${created.body.id}`, { token, body: change });
      assert.equal(res.status, 422, JSON.stringify(res.body));
      assert.equal(res.body.error.param, param);
    }
    const empty = await call("PATCH", `/api/v1/webhook-endpoints/${created.body.id}`, { token, body: {} });
    assert.equal(empty.status, 422);

    // The app's settings cannot widen an API endpoint past the seven events.
    (globalThis as Record<string, unknown>).__parityUser = { id: a.adminUserId, tenantId: a.tenant.id, role: "admin", permissions: [] };
    const settings = await loader.load("app/api/admin/integrations/webhooks/[id]/route.ts");
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      const widened = await callRoute(settings, "PATCH", { id: created.body.id }, { events: ["client_invoice_paid"] });
      assert.equal(widened.status, 400, JSON.stringify(widened.body));
      const allowed = await callRoute(settings, "PATCH", { id: created.body.id }, { events: ["deliverable_status_changed", "project_updated"] });
      assert.equal(allowed.status, 200, JSON.stringify(allowed.body));
      const appMade = await callRoute(settings, "PATCH", { id: uiEndpoint.id }, { events: ["client_invoice_paid", "project_created"] });
      assert.equal(appMade.status, 200, "an app-made endpoint keeps every event");
    });
    await prisma.webhookEndpoint.update({ where: { id: created.body.id }, data: { events: ["deliverable_status_changed"] } });

    /* ---------------- deliveries follow the subscription ---------------- */
    await resetWriteBurst();
    await prisma.webhookDelivery.deleteMany({});
    const projectEdit = await call("PATCH", `/api/v1/projects/${a.project.id}`, { token, body: { name: "Renamed" } });
    assert.equal(projectEdit.status, 200);
    assert.equal(await prisma.webhookDelivery.count({ where: { endpointId: created.body.id } }), 0, "not subscribed to project_updated");
    const statusEdit = await call("PATCH", `/api/v1/deliverables/${a.deliverable.id}`, { token, body: { status: "APPROVED" } });
    assert.equal(statusEdit.status, 200);
    const delivered = await prisma.webhookDelivery.findMany({ where: { endpointId: created.body.id } });
    assert.deepEqual(delivered.map((row) => row.event), ["deliverable_status_changed"]);
    assert.equal(await prisma.webhookDelivery.count({ where: { endpointId: uiEndpoint.id } }), 0);

    /* ---------------- test ---------------- */
    const received: { url: string; headers: Record<string, string>; body: string }[] = [];
    // Sends go through the address-pinned transport, which stands in for the network here.
    webhookTransport.post = async (url, headers, body) => {
      received.push({ url, headers, body });
      return 200;
    };
    const sent = await call("POST", `/api/v1/webhook-endpoints/${created.body.id}/test`, { token });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.deepEqual(sent.body, { delivered: true, status_code: 200, error: null });
    assert.equal(received.length, 1);
    assert.equal(received[0]!.url, "https://hooks2.shade.example/pe");
    assert.equal(received[0]!.headers["pe-event"], "test");
    assert.ok(verifyWebhookSignature(created.body.secret, received[0]!.body, received[0]!.headers["pe-signature"]!, Math.floor(Date.now() / 1000)));
    const testRow = await prisma.webhookDelivery.findFirstOrThrow({ where: { endpointId: created.body.id, event: "test" } });
    assert.equal(testRow.status, "delivered");

    webhookTransport.post = async () => 500;
    const failed = await call("POST", `/api/v1/webhook-endpoints/${created.body.id}/test`, { token });
    assert.equal(failed.status, 200);
    assert.equal(failed.body.delivered, false);
    assert.equal(failed.body.status_code, 500);
    assert.match(failed.body.error, /500/);
    webhookTransport.post = realPost;

    /* ---------------- delete ---------------- */
    const removed = await call("DELETE", `/api/v1/webhook-endpoints/${created.body.id}`, { token });
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.body, { id: created.body.id, deleted: true });
    assert.equal(await prisma.webhookEndpoint.count({ where: { id: created.body.id } }), 0);
    assert.equal((await call("GET", `/api/v1/webhook-endpoints/${created.body.id}`, { token })).status, 404);

    // Each API write is in the activity log under the token's name (FR-011).
    const logged = await prisma.activity.findMany({ where: { tenantId: a.tenant.id, description: { contains: "webhook endpoint" } }, select: { metadata: true } });
    assert.ok(logged.length >= 4, `expected the create, updates and delete in the activity log, got ${logged.length}`);
    assert.ok(logged.every((entry) => (entry.metadata as { actor?: string }).actor?.startsWith("api:")));
  } finally {
    webhookTransport.post = realPost;
    await loader.cleanup();
    await db.stop();
  }
});
