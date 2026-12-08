/**
 * The write burst limit (FR-010): 20 writes per 10 seconds per token, on top
 * of the 120 a minute every request counts against. The 21st write is a 429
 * with Retry-After and changes nothing; reads are not in the burst.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { bootApiV1, seedWorkspace } from "./harness";

test("the 21st write in 10 seconds is refused, and reads keep working", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken } = env;
  try {
    const a = await seedWorkspace(prisma, "write-burst-a");
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Busy", ["deliverables:read", "deliverables:write"]);
    for (let i = 1; i <= 20; i += 1) {
      const res = await call("PATCH", `/api/v1/deliverables/${a.deliverable.id}`, { token, body: { title: `Take ${i}` } });
      assert.equal(res.status, 200, `write ${i}: ${JSON.stringify(res.body)}`);
    }
    const refused = await call("PATCH", `/api/v1/deliverables/${a.deliverable.id}`, { token, body: { title: "Take 21" } });
    assert.equal(refused.status, 429);
    assert.equal(refused.body.error.code, "rate_limited");
    assert.ok(Number(refused.headers.get("retry-after")) > 0);
    assert.equal((await prisma.deliverable.findUniqueOrThrow({ where: { id: a.deliverable.id } })).title, "Take 20");
    assert.equal((await call("GET", `/api/v1/deliverables/${a.deliverable.id}`, { token })).status, 200, "reads are not in the write burst");
  } finally {
    await db.stop();
  }
});
