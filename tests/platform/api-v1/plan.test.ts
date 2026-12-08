/**
 * The plan gate (FR-004): a workspace whose plan fails isWritable gets 402
 * plan_inactive on every v1 call, where /api/mcp answers 401 for the same
 * token. A bad token on a lapsed workspace is still a 401. A workspace on the
 * Free plan gets 402 plan_required, and every paid plan, retired ones included,
 * gets the API (lib/billing/plan-features.ts).
 */
import test from "node:test";
import assert from "node:assert/strict";

import { ALL_READ_SCOPES, bootApiV1, seedWorkspace } from "./harness";

test("a lapsed plan answers 402 on v1, and good standing answers 200", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken } = env;
  try {
    const a = await seedWorkspace(prisma, "plan-a");
    await prisma.tenant.update({ where: { id: a.tenant.id }, data: { planTier: "PRODUCTION" } });
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Partner", ALL_READ_SCOPES);
    const setStatus = (status: "ACTIVE" | "PAST_DUE" | "TRIALING" | "SUSPENDED" | "CANCELED") =>
      prisma.tenant.update({ where: { id: a.tenant.id }, data: { status } });

    for (const status of ["CANCELED", "SUSPENDED"] as const) {
      await setStatus(status);
      for (const url of ["/api/v1/me", "/api/v1/projects", `/api/v1/projects/${a.project.id}`]) {
        const res = await call("GET", url, { token });
        assert.equal(res.status, 402, `${status} ${url}`);
        assert.equal(res.body.error.type, "plan");
        assert.equal(res.body.error.code, "plan_inactive");
      }
      const bad = await call("GET", "/api/v1/me", { token: "pe_not-a-real-token-at-all-xxxxxxxxxx" });
      assert.equal(bad.status, 401, "an unknown token is a 401 whatever the plan");
    }

    for (const status of ["ACTIVE", "PAST_DUE", "TRIALING"] as const) {
      await setStatus(status);
      assert.equal((await call("GET", "/api/v1/projects", { token })).status, 200, status);
    }

    // The API comes with every paid plan. The Free plan answers plan_required,
    // and the same token works again after an upgrade.
    const setPlan = (planTier: "FREE" | "SOLO" | "STUDIO" | "PRODUCTION" | "AGENCY", status: "ACTIVE" | "FREE" = "ACTIVE") =>
      prisma.tenant.update({ where: { id: a.tenant.id }, data: { planTier, status, stripeSubscriptionId: status === "FREE" ? null : "sub_plan_a" } });
    await setPlan("FREE", "FREE");
    const refused = await call("GET", "/api/v1/projects", { token });
    assert.equal(refused.status, 402, "FREE");
    assert.equal(refused.body.error.type, "plan");
    assert.equal(refused.body.error.code, "plan_required");
    assert.match(refused.body.error.message, /Production Engine/);
    for (const planTier of ["SOLO", "STUDIO", "PRODUCTION", "AGENCY"] as const) {
      await setPlan(planTier);
      assert.equal((await call("GET", "/api/v1/projects", { token })).status, 200, planTier);
    }
  } finally {
    await db.stop();
  }
});

