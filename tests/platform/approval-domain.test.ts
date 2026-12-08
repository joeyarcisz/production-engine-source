/**
 * WS2, approval → project → budget (kill shot #2): "your client taps
 * Approve and the job exists, budgeted."
 *
 * The public flow under test:
 *  1. issueApprovalToken (tenant scope) mints a 64-hex token.
 *  2. resolveApprovalToken (NO tenant context, the public route) resolves
 *     the tenant FROM the token row via the quarantined lib/public-tokens.ts.
 *  3. approveEstimateScenario (inside the resolved tenant scope) atomically:
 *     consumes the PENDING token, marks the estimate APPROVED, creates the
 *     Project, seeds the Budget cents-exact from the scenario's normalized
 *     lines, and appends an APPROVED snapshot (ONE transaction).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

const generated = {
  title: "Acme brand spot",
  lineItems: [
    {
      name: "DP",
      category: "CREW",
      department: "Camera",
      rateType: "DAY",
      unitRate: 1500,
      quantity: 1,
      days: 2,
      lineTotal: 3000,
      notes: null,
    },
    {
      name: "Production Fee",
      category: "PRODUCTION_FEE",
      department: "Production",
      rateType: "PERCENT_OF_BTL",
      unitRate: 25,
      quantity: 1,
      days: 1,
      lineTotal: 0,
      notes: null,
    },
  ],
  warnings: [],
  assumptions: ["a1"],
};

test("approval → project → budget domain", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { createEstimateFromGeneration } = await import("../../lib/estimates");
    const { issueApprovalToken, approveEstimateScenario, ApprovalConflictError } = await import(
      "../../lib/approvals"
    );
    const { getApprovalOptionsPageData } = await import("../../lib/approval-options");
    const { resolveApprovalToken } = await import("../../lib/public-tokens");
    const { isPublicToken } = await import("../../lib/tokens");

    const a = await prisma.tenant.create({ data: { slug: "appr-a", name: "Tenant A" } });
    const b = await prisma.tenant.create({ data: { slug: "appr-b", name: "Tenant B" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    const estimate = await asA(() =>
      createEstimateFromGeneration({
        title: "Acme brand spot",
        scenarios: [
          { key: "A", name: "Lean", generated },
          { key: "B", name: "Recommended", generated },
        ],
      })
    );

    let token = "";

    await t.test("issueApprovalToken mints a public token and marks the estimate SENT", async () => {
      const issued = await asA(() => issueApprovalToken(estimate.id));
      token = issued.token;
      assert.equal(isPublicToken(token), true);
      const est = await asA(() => prisma.estimate.findFirst({ where: { id: estimate.id } }));
      assert.equal(est?.status, "SENT");
    });

    await t.test("resolveApprovalToken works with NO tenant context (public route)", async () => {
      const resolved = await resolveApprovalToken(token);
      assert.ok(resolved);
      assert.equal(resolved!.tenantId, a.id);
      assert.equal(resolved!.estimateId, estimate.id);
      assert.equal(resolved!.status, "PENDING");
      // Unknown-but-well-formed token → null; malformed shape → null (no DB hit).
      assert.equal(await resolveApprovalToken("deadbeef".repeat(8)), null);
      assert.equal(await resolveApprovalToken("not-a-token"), null);
    });

    await t.test("public options loader renders choices without approving", async () => {
      const page = await getApprovalOptionsPageData(token);
      assert.equal(page.state, "pending");
      assert.equal(page.estimate?.title, "Acme brand spot");
      assert.equal(page.scenarios.length, 2);
      const recommended = page.scenarios.find((s) => s.key === "B");
      assert.equal(recommended?.name, "Recommended");
      assert.equal(recommended?.total, "$3,750.00");
      assert.equal(recommended?.lines.length, 2);
      assert.equal(await asA(() => prisma.project.count()), 0);
    });

    await t.test("approve seeds Project + Budget cents-exact in ONE transaction", async () => {
      const resolved = await resolveApprovalToken(token);
      const result = await withTenant({ tenantId: resolved!.tenantId }, () =>
        approveEstimateScenario({
          token,
          scenarioKey: "B",
          clientNote: "Looks great, go.",
          ip: "203.0.113.7",
          userAgent: "test-agent",
        })
      );

      assert.equal(result.project.name, "Acme brand spot");
      assert.equal(result.project.approvedScenarioKey, "B");
      assert.equal(result.project.estimateId, estimate.id);

      // Cents-exact seed: $3,000 crew + 25% of $3,000 BTL = $3,750.
      assert.equal(result.budget.subtotalCents, 300_000);
      assert.equal(result.budget.totalCents, 375_000);
      assert.equal(result.lines.length, 2);
      const byName = new Map(result.lines.map((l) => [l.name, l]));
      assert.equal(byName.get("DP")?.estimateCents, 300_000);
      assert.equal(byName.get("Production Fee")?.estimateCents, 75_000);
      const lineSum = result.lines.reduce((sum, l) => sum + l.estimateCents, 0);
      assert.equal(lineSum, result.budget.totalCents, "budget lines sum to the budget total");

      // Estimate flipped, snapshot appended, token consumed with audit trail.
      const est = await asA(() => prisma.estimate.findFirst({ where: { id: estimate.id } }));
      assert.equal(est?.status, "APPROVED");
      assert.equal(est?.currentVersion, 2);
      const snap = await asA(() =>
        prisma.estimateSnapshot.findFirst({ where: { estimateId: estimate.id, version: 2 } })
      );
      assert.equal(snap?.reason, "APPROVED");
      const at = await asA(() => prisma.approvalToken.findFirst({ where: { token } }));
      assert.equal(at?.status, "APPROVED");
      assert.equal(at?.approvedScenarioKey, "B");
      assert.equal(at?.approvedIp, "203.0.113.7");
      assert.ok(at?.approvedAt);

      const page = await getApprovalOptionsPageData(token);
      assert.equal(page.state, "approved");
      assert.equal(page.approvedScenarioKey, "B");
    });

    await t.test("second approve conflicts; exactly one project exists", async () => {
      await assert.rejects(
        withTenant({ tenantId: a.id }, () =>
          approveEstimateScenario({ token, scenarioKey: "A" })
        ),
        ApprovalConflictError
      );
      assert.equal(await asA(() => prisma.project.count()), 1);
      const at = await asA(() => prisma.approvalToken.findFirst({ where: { token } }));
      assert.equal(at?.approvedScenarioKey, "B", "original approval untouched");
    });

    await t.test("unknown scenario key rejects without consuming the token", async () => {
      const issued = await asA(() => issueApprovalToken(estimate.id));
      await assert.rejects(
        withTenant({ tenantId: a.id }, () =>
          approveEstimateScenario({ token: issued.token, scenarioKey: "Z" })
        ),
        /scenario/i
      );
      const at = await asA(() => prisma.approvalToken.findFirst({ where: { token: issued.token } }));
      assert.equal(at?.status, "PENDING");
    });

    await t.test("cross-tenant: B sees no project, budget, or token", async () => {
      assert.equal(await asB(() => prisma.project.count()), 0);
      assert.equal(await asB(() => prisma.budget.count()), 0);
      assert.equal(await asB(() => prisma.approvalToken.count()), 0);
      assert.ok((await prismaUnsafe.project.count()) >= 1, "rows really exist unscoped");
    });
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // client never came up
    }
    await db.stop();
  }
});
