/**
 * A webhook sends a token nothing it could not read (FR-005, FR-022), and
 * stops when the token does.
 *
 * Each of the seven events carries a record's v1 shape, so each one needs
 * the read scope for that record: project_updated needs projects:read, the
 * deliverable and review note events need deliverables:read, and the shoot
 * day events need schedule:read. webhooks:manage alone subscribes to nothing.
 * The check runs when an endpoint is made or its events change (403
 * insufficient_scope, naming the scope), and again each time an event is
 * queued, so a subscription can never outlive the access behind it.
 *
 * Revoking a token pauses the endpoints it made, in the same transaction.
 * A revoked or expired token's endpoint is never queued another delivery,
 * even if Settings resumes it. Endpoints made in Settings are unaffected.
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { bootApiV1, seedWorkspace } from "./harness";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

test("an endpoint hears only events its token can read, and only while the token is live", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, withTenant, call, makeToken, resetWriteBurst } = env;
  try {
    const { enqueueWebhookEvent, encryptWebhookUrl } = await import("../../../lib/webhooks");
    const { revokeApiToken } = await import("../../../lib/api-tokens");
    const a = await seedWorkspace(prisma, "whsc-a");
    const scope = { tenantId: a.tenant.id, userId: a.adminUserId };

    const manageOnly = await makeToken(a.tenant.id, a.adminUserId, "Manage only", ["webhooks:manage"]);
    const deliverablesOnly = await makeToken(a.tenant.id, a.adminUserId, "Deliverables", ["webhooks:manage", "deliverables:read"]);
    const everything = await makeToken(a.tenant.id, a.adminUserId, "Everything", ["webhooks:manage", "projects:read", "deliverables:read", "schedule:read"]);

    const endpoint = (events: string[]) => ({ name: "Sync", url: "https://hooks.example.com/pe", events });

    /* ---------------- create and PATCH need each event's read scope ---------------- */
    const cases: [typeof manageOnly, string[], string][] = [
      [manageOnly, ["project_updated"], "projects:read"],
      [manageOnly, ["deliverable_created"], "deliverables:read"],
      [manageOnly, ["review_note_created"], "deliverables:read"],
      [manageOnly, ["schedule_day_created"], "schedule:read"],
      [deliverablesOnly, ["deliverable_status_changed", "schedule_day_updated"], "schedule:read"],
      [deliverablesOnly, ["project_updated", "deliverable_version_created"], "projects:read"],
    ];
    for (const [token, events, missing] of cases) {
      const res = await call("POST", "/api/v1/webhook-endpoints", { token: token.token, body: endpoint(events) });
      assert.equal(res.status, 403, `${events.join(",")} answered ${res.status}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error.code, "insufficient_scope");
      assert.equal(res.body.error.param, missing);
      assert.match(res.body.error.message, new RegExp(missing));
    }
    assert.equal(await prisma.webhookEndpoint.count({ where: { tenantId: a.tenant.id } }), 0, "no refused endpoint was saved");

    await resetWriteBurst();
    const allowed = await call("POST", "/api/v1/webhook-endpoints", {
      token: deliverablesOnly.token,
      body: endpoint(["deliverable_created", "deliverable_status_changed", "deliverable_version_created", "review_note_created"]),
    });
    assert.equal(allowed.status, 201, JSON.stringify(allowed.body));

    const widen = await call("PATCH", `/api/v1/webhook-endpoints/${allowed.body.id}`, { token: deliverablesOnly.token, body: { events: ["deliverable_created", "project_updated"] } });
    assert.equal(widen.status, 403, JSON.stringify(widen.body));
    assert.equal(widen.body.error.param, "projects:read");
    const kept = await prisma.webhookEndpoint.findUniqueOrThrow({ where: { id: allowed.body.id } });
    assert.equal(kept.events.length, 4, "a refused PATCH changes nothing");

    const rename = await call("PATCH", `/api/v1/webhook-endpoints/${allowed.body.id}`, { token: deliverablesOnly.token, body: { name: "Renamed" } });
    assert.equal(rename.status, 200, "a PATCH that leaves the events alone needs no read scope check");

    const full = await call("POST", "/api/v1/webhook-endpoints", {
      token: everything.token,
      body: endpoint(["project_updated", "deliverable_created", "schedule_day_updated"]),
    });
    assert.equal(full.status, 201, JSON.stringify(full.body));

    /* ---------------- the queue checks the token each time ---------------- */
    // A row that predates the create-time check: an API endpoint whose token cannot read projects.
    const stale = await prisma.webhookEndpoint.create({
      data: {
        tenantId: a.tenant.id,
        name: "Stale",
        kind: "webhook",
        urlEncrypted: encryptWebhookUrl("https://hooks.example.com/stale"),
        urlHost: "hooks.example.com",
        events: ["project_updated", "deliverable_created"],
        createdVia: "api",
        createdByCredentialId: manageOnly.id,
      },
    });
    const settings = await prisma.webhookEndpoint.create({
      data: {
        tenantId: a.tenant.id,
        name: "Made in Settings",
        kind: "webhook",
        urlEncrypted: encryptWebhookUrl("https://hooks.example.com/app"),
        urlHost: "hooks.example.com",
        events: ["project_updated", "deliverable_created"],
      },
    });

    async function queuedFor(event: "project_updated" | "deliverable_created") {
      await prisma.webhookDelivery.deleteMany({});
      await withTenant(scope, () => enqueueWebhookEvent(event, { summary: "Changed", data: {} }));
      const rows = await prisma.webhookDelivery.findMany({ select: { endpointId: true } });
      return new Set(rows.map((row) => row.endpointId));
    }

    let got = await queuedFor("project_updated");
    assert.deepEqual(got, new Set([full.body.id, settings.id]), "a token without projects:read hears no project_updated");
    got = await queuedFor("deliverable_created");
    assert.deepEqual(got, new Set([allowed.body.id, full.body.id, settings.id]), "deliverables:read is enough for deliverable_created");
    assert.ok(!got.has(stale.id));

    /* ---------------- revoking pauses, and a dead token hears nothing ---------------- */
    await withTenant(scope, async () => {
      assert.equal(await revokeApiToken(everything.id, a.adminUserId), true);
    });
    const paused = await prisma.webhookEndpoint.findUniqueOrThrow({ where: { id: full.body.id } });
    assert.equal(paused.enabled, false, "revoking a token pauses the endpoints it made");
    assert.equal((await prisma.webhookEndpoint.findUniqueOrThrow({ where: { id: allowed.body.id } })).enabled, true, "another token's endpoint is untouched");
    assert.equal((await prisma.webhookEndpoint.findUniqueOrThrow({ where: { id: settings.id } })).enabled, true);

    // Even resumed from Settings, the revoked token's endpoint is never queued.
    await prisma.webhookEndpoint.update({ where: { id: full.body.id }, data: { enabled: true } });
    got = await queuedFor("project_updated");
    assert.deepEqual(got, new Set([settings.id]), "a revoked token's endpoint hears nothing");

    // An expired token stops the same way, with no revoke.
    await prisma.apiToken.update({ where: { id: deliverablesOnly.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    got = await queuedFor("deliverable_created");
    assert.deepEqual(got, new Set([settings.id]), "an expired token's endpoint hears nothing");
  } finally {
    await db.stop();
  }
});
