/**
 * Idempotency keys on POST (FR-009, US2 scenario 1). A retry with the same key
 * and body replays the stored response and writes nothing new; the same key
 * with another body is 409 idempotency_mismatch; a request still running is
 * 409 idempotency_in_progress until its row is 60 seconds old and counts as
 * abandoned; a key lasts 24 hours; a failed request frees its key. The race
 * between two concurrent requests is proved against a real Postgres in
 * idempotency-concurrency.integration.test.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { bootApiV1, seedWorkspace } from "./harness";

test("a retried POST replays, a changed body is refused, and an abandoned key is retaken", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken } = env;
  try {
    const a = await seedWorkspace(prisma, "idem-a");
    const shade = await makeToken(a.tenant.id, a.adminUserId, "Shade", ["projects:read", "links:write", "projects:write"]);
    const other = await makeToken(a.tenant.id, a.adminUserId, "Other", ["projects:read", "links:write"]);
    const url = `/api/v1/projects/${a.project.id}/links`;
    const body = { provider: "shade", external_id: "drive_1", url: "https://app.shade.inc/d/1", label: "Drive" };
    const links = () => prisma.externalLink.count({ where: { projectId: a.project.id, provider: "shade", externalId: "drive_1" } });

    const first = await call("POST", url, { token: shade.token, body, headers: { "Idempotency-Key": "key-1" } });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.headers.get("idempotent-replayed"), null);
    const second = await call("POST", url, { token: shade.token, body: { label: "Drive", url: body.url, external_id: "drive_1", provider: "shade" }, headers: { "Idempotency-Key": "key-1" } });
    assert.equal(second.status, 201, "the replay answers with the stored status");
    assert.deepEqual(second.body, first.body, "both responses are identical");
    assert.equal(second.headers.get("idempotent-replayed"), "true");
    assert.equal(await links(), 1, "exactly one link exists");
    const activityRows = await prisma.activity.count({ where: { tenantId: a.tenant.id } });
    assert.equal(activityRows, 1, "the replay did not run the write again");

    // Same key, another body.
    const mismatch = await call("POST", url, { token: shade.token, body: { ...body, label: "Changed" }, headers: { "Idempotency-Key": "key-1" } });
    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.body.error.type, "conflict");
    assert.equal(mismatch.body.error.code, "idempotency_mismatch");
    // Same key on another route is another request too.
    const otherRoute = await call("POST", "/api/v1/projects", { token: shade.token, body: { name: "Keyed" }, headers: { "Idempotency-Key": "key-1" } });
    assert.equal(otherRoute.status, 409);
    assert.equal(otherRoute.body.error.code, "idempotency_mismatch");

    // Keys belong to one token: another token's key-1 is its own request.
    const theirs = await call("POST", url, { token: other.token, body: { ...body, external_id: "drive_2" }, headers: { "Idempotency-Key": "key-1" } });
    assert.equal(theirs.status, 201);

    // A request that failed frees its key, so a corrected retry runs.
    const failed = await call("POST", url, { token: shade.token, body: { ...body, external_id: "drive_3", deliverable_id: "missing" }, headers: { "Idempotency-Key": "key-2" } });
    assert.equal(failed.status, 404);
    const corrected = await call("POST", url, { token: shade.token, body: { ...body, external_id: "drive_3" }, headers: { "Idempotency-Key": "key-2" } });
    assert.equal(corrected.status, 201, JSON.stringify(corrected.body));

    // A bad key is refused before anything runs.
    const tooLong = await call("POST", url, { token: shade.token, body: { ...body, external_id: "drive_4" }, headers: { "Idempotency-Key": "k".repeat(256) } });
    assert.equal(tooLong.status, 422);
    assert.equal(tooLong.body.error.code, "invalid_idempotency_key");

    // In progress: a fresh row blocks, a row older than 60 seconds is abandoned and retaken.
    const { requestHash } = await import("../../../lib/api-v1/idempotency");
    const pendingBody = { ...body, external_id: "drive_5" };
    const hash = requestHash("POST", url, pendingBody);
    const pending = await prisma.apiIdempotencyKey.create({
      data: {
        tenantId: a.tenant.id,
        credentialId: shade.id,
        key: "key-3",
        requestHash: hash,
        state: "in_progress",
        lockedAt: new Date(Date.now() - 10_000),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const blocked = await call("POST", url, { token: shade.token, body: pendingBody, headers: { "Idempotency-Key": "key-3" } });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, "idempotency_in_progress");
    await prisma.apiIdempotencyKey.update({ where: { id: pending.id }, data: { lockedAt: new Date(Date.now() - 61_000) } });
    const retaken = await call("POST", url, { token: shade.token, body: pendingBody, headers: { "Idempotency-Key": "key-3" } });
    assert.equal(retaken.status, 201, JSON.stringify(retaken.body));
    const settled = await prisma.apiIdempotencyKey.findUniqueOrThrow({ where: { id: pending.id } });
    assert.equal(settled.state, "completed");
    assert.equal(settled.responseStatus, 201);

    // A key older than 24 hours is spent: the same key runs as new.
    await prisma.apiIdempotencyKey.updateMany({ where: { credentialId: shade.id, key: "key-1" }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await call("POST", url, { token: shade.token, body: { ...body, external_id: "drive_6" }, headers: { "Idempotency-Key": "key-1" } });
    assert.equal(expired.status, 201);
    const row = await prisma.apiIdempotencyKey.findFirstOrThrow({ where: { credentialId: shade.id, key: "key-1" } });
    const hours = (row.expiresAt.getTime() - Date.now()) / 3_600_000;
    assert.ok(hours > 23.9 && hours <= 24, `a key lasts 24 hours, got ${hours}`);

    // Without a key, every POST runs.
    const unkeyed = await call("POST", url, { token: shade.token, body: { ...body, external_id: "drive_7" } });
    assert.equal(unkeyed.status, 201);
    assert.equal((await call("POST", url, { token: shade.token, body: { ...body, external_id: "drive_7" } })).status, 409, "an unkeyed retry is a duplicate");

    // A write that succeeded keeps its key when storing the reply fails: no release, no 500.
    const c = await seedWorkspace(prisma, "idem-complete");
    const shadeC = await makeToken(c.tenant.id, c.adminUserId, "Shade", ["projects:read", "links:write"]);
    const urlC = `/api/v1/projects/${c.project.id}/links`;
    const bodyC = { provider: "shade", external_id: "drive_c", url: "https://app.shade.inc/d/c", label: "Drive" };
    const linksC = () => prisma.externalLink.count({ where: { projectId: c.project.id, provider: "shade", externalId: "drive_c" } });

    // Make the one update that stores the reply throw, once.
    const { prisma: scoped } = await import("../../../lib/prisma");
    const delegate = scoped.apiIdempotencyKey;
    const original = delegate.updateMany;
    let thrown = 0;
    (delegate as { updateMany: unknown }).updateMany = (...args: unknown[]) => {
      if (thrown === 0) {
        thrown += 1;
        return Promise.reject(new Error("simulated failure recording the reply"));
      }
      return (original as (...a: unknown[]) => unknown).apply(delegate, args);
    };
    let keyed;
    try {
      keyed = await call("POST", urlC, { token: shadeC.token, body: bodyC, headers: { "Idempotency-Key": "key-c" } });
    } finally {
      (delegate as { updateMany: unknown }).updateMany = original;
    }
    assert.equal(thrown, 1, "the reply update was attempted and failed");
    assert.equal(keyed.status, 201, JSON.stringify(keyed.body));
    assert.ok(keyed.body.id, "the client still gets the created link");
    assert.equal(await linksC(), 1, "exactly one link was written");
    const keptRow = await prisma.apiIdempotencyKey.findFirst({ where: { credentialId: shadeC.id, key: "key-c" } });
    assert.ok(keptRow, "the key was not released");
    assert.equal(keptRow.state, "in_progress");
  } finally {
    await db.stop();
  }
});

test("a stored response never keeps a secret", async () => {
  const { stripSecrets, requestHash } = await import("../../../lib/api-v1/idempotency");
  assert.deepEqual(stripSecrets({ id: "w1", url: "https://x.test", secret: "whsec_EXAMPLE", nested: { signing_secret: "s", keep: 1 } }), {
    id: "w1",
    url: "https://x.test",
    nested: { keep: 1 },
  });
  assert.equal(requestHash("POST", "/a", { b: 1, a: 2 }), requestHash("POST", "/a", { a: 2, b: 1 }), "key order does not change the hash");
  assert.notEqual(requestHash("POST", "/a", { a: 1 }), requestHash("POST", "/b", { a: 1 }));
});
