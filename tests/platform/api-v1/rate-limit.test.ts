/**
 * Per-token rate limit (FR-010): 120 requests a minute. The 121st is a 429
 * with Retry-After and the v1 error shape, and another token is unaffected.
 * The write burst (20 in 10 seconds) is asserted by configuration here; it
 * is exercised end to end with the first write routes in Phase B.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { bootApiV1, seedWorkspace } from "./harness";

test("the 121st request in a minute is refused, per token", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken } = env;
  try {
    const a = await seedWorkspace(prisma, "rate-a");
    const busy = await makeToken(a.tenant.id, a.adminUserId, "Busy", ["projects:read"]);
    const calm = await makeToken(a.tenant.id, a.adminUserId, "Calm", ["projects:read"]);

    for (let i = 1; i <= 120; i += 1) {
      const res = await call("GET", "/api/v1/me", { token: busy.token });
      assert.equal(res.status, 200, `request ${i}`);
    }
    const refused = await call("GET", "/api/v1/projects", { token: busy.token });
    assert.equal(refused.status, 429);
    assert.equal(refused.body.error.type, "rate_limit");
    assert.equal(refused.body.error.code, "rate_limited");
    const retryAfter = Number(refused.headers.get("retry-after"));
    assert.ok(retryAfter > 0 && retryAfter <= 60, `Retry-After is ${retryAfter}`);

    assert.equal((await call("GET", "/api/v1/me", { token: calm.token })).status, 200, "another token has its own bucket");

    const rows = await prisma.apiRateLimit.count({ where: { ip: `api_v1:${busy.id}` } });
    assert.equal(rows, 120, "the bucket is keyed by token id, and a refused call is not counted");
  } finally {
    await db.stop();
  }
});

test("the limits are the FR-010 numbers", async () => {
  const { RATE_LIMITS } = await import("../../../lib/rate-limit");
  assert.deepEqual(RATE_LIMITS.apiV1, { action: "api_v1", windowMs: 60_000, maxRequests: 120 });
  assert.deepEqual(RATE_LIMITS.apiV1Write, { action: "api_v1_write", windowMs: 10_000, maxRequests: 20 });
});
