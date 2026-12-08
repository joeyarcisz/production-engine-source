/**
 * Production Engine's MCP server end to end, through the real /api/mcp route:
 * the token gate (missing, wrong, revoked, maker demoted or suspended), tenant
 * isolation (another workspace's data never answers), and the money a client
 * reads (get_budget uses the same cost stack as the Budget tab).
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("the MCP server answers only live admin tokens, only with their own workspace", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the MCP server proof could not start a database; do not skip it in CI.");
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const tokens = await import("../../lib/api-tokens");
    const { POST, GET } = await import("../../app/api/mcp/route");
    const { NO_SATURATION_MESSAGE } = await import("../../lib/mcp/saturation-tools");

    const a = await prismaUnsafe.tenant.create({ data: { slug: "mcp-a", status: "ACTIVE", planTier: "PRODUCTION", name: "Studio A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "mcp-b", status: "ACTIVE", name: "Studio B" } });
    await prismaUnsafe.membership.create({
      data: { tenantId: a.id, clerkUserId: "user-admin", email: "admin@a.test", role: "ADMIN" },
    });
    await prismaUnsafe.membership.create({
      data: { tenantId: a.id, clerkUserId: "user-owner", email: "owner@a.test", role: "OWNER" },
    });

    const clientA = await prismaUnsafe.client.create({ data: { tenantId: a.id, name: "Acme Foods" } });
    const clientB = await prismaUnsafe.client.create({ data: { tenantId: b.id, name: "Secret Client" } });
    const spot = await prismaUnsafe.project.create({
      data: { tenantId: a.id, clientId: clientA.id, name: "Spring Spot", status: "pre_production" },
    });
    await prismaUnsafe.project.create({
      data: { tenantId: a.id, clientId: clientA.id, name: "Spring Gone", deletedAt: new Date() },
    });
    const secret = await prismaUnsafe.project.create({
      data: { tenantId: b.id, clientId: clientB.id, name: "Spring Secret" },
    });
    const budget = await prismaUnsafe.projectBudget.create({
      data: { tenantId: a.id, projectId: spot.id, contingencyBps: 1_000 },
    });
    await prismaUnsafe.budgetLineItem.createMany({
      data: [
        // 2 days x $1,500 = $3,000, actual $2,800
        { tenantId: a.id, budgetId: budget.id, category: "B", description: "DP", unitRateCents: 150_000, days: 2, actualCents: 280_000 },
        // Flat $1,000 camera package
        { tenantId: a.id, budgetId: budget.id, category: "G", description: "Camera package", unitRateCents: 100_000, rateType: "FLAT" },
        // A $0 planning stub outside the AICP rollup
        { tenantId: a.id, budgetId: budget.id, category: "P", description: "Maybe drone", unitRateCents: 0 },
      ],
    });

    const make = (tenantId: string, userId: string, name: string) =>
      withTenant({ tenantId }, () => tokens.createApiToken({ userId, name }));
    const { token, id: tokenId } = await make(a.id, "user-admin", "Claude");
    assert.ok(token.startsWith("pe_"));
    const stored = await prismaUnsafe.apiToken.findUniqueOrThrow({ where: { id: tokenId } });
    assert.notEqual(stored.tokenHash, token, "only a hash is stored");
    assert.equal(stored.tokenHash, tokens.hashApiToken(token));

    let seq = 0;
    const rpc = async (method: string, params: unknown, bearer: string | null = token) => {
      const res = await POST(
        new Request("http://localhost/api/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method, params }),
        }),
      );
      return { status: res.status, body: res.status === 202 ? null : await res.json() };
    };
    const tool = async (name: string, args: Record<string, unknown> = {}) => {
      const { status, body } = await rpc("tools/call", { name, arguments: args });
      assert.equal(status, 200);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tool output is asserted field by field below
      return body.result as { isError: boolean; structuredContent?: Record<string, any>; content: { text: string }[] };
    };

    // The gate.
    assert.equal((await rpc("tools/list", {}, null)).status, 401);
    assert.equal((await rpc("tools/list", {}, "pe_not-a-real-token-at-all-xxxxxxxx")).status, 401);
    assert.equal((await GET()).status, 405);

    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test" } });
    assert.equal(init.body.result.serverInfo.name, "production-engine");
    const notice = await POST(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      }),
    );
    assert.equal(notice.status, 202);

    const listed = await rpc("tools/list", {});
    assert.ok(listed.body.result.tools.some((entry: { name: string }) => entry.name === "get_budget"));

    const who = await tool("whoami");
    assert.deepEqual(who.structuredContent?.workspace, { id: a.id, name: "Studio A" });
    assert.equal(who.structuredContent?.member.email, "admin@a.test");

    // Isolation: search sees workspace A only, and never a deleted project.
    const found = await tool("search", { query: "spring" });
    assert.deepEqual(found.structuredContent?.projects.map((row: { name: string }) => row.name), ["Spring Spot"]);
    const projects = await tool("list_projects");
    assert.deepEqual(projects.structuredContent?.data.map((row: { id: string }) => row.id), [spot.id]);
    const theirs = await tool("get_project", { projectId: secret.id });
    assert.equal(theirs.isError, true, "another workspace's project is simply not found");
    const theirBudget = await tool("get_budget", { projectId: secret.id });
    assert.equal(theirBudget.isError, true);

    // The money.
    const got = await tool("get_budget", { projectId: spot.id });
    assert.equal(got.isError, false);
    const view = got.structuredContent!;
    assert.deepEqual(view.subtotal, { amount: 400_000, currency: "USD", display: "$4,000.00" });
    assert.equal(view.contingency.amount, 40_000);
    assert.equal(view.total.amount, 440_000);
    assert.equal(view.actualTotal.amount, 280_000);
    assert.deepEqual(view.categories.map((category: { code: string }) => category.code), ["B", "G"]);
    assert.equal(view.categories[0].lines[0].actual.amount, 280_000);
    assert.deepEqual(view.linesOutsideTotals.map((line: { description: string }) => line.description), ["Maybe drone"]);

    // Saturation: a workspace that never signed in says so instead of failing.
    const saturation = await tool("list_saturation_projects");
    assert.equal(saturation.isError, false);
    assert.deepEqual(saturation.structuredContent, { connected: false, message: NO_SATURATION_MESSAGE, projects: [] });

    // Bad arguments are a protocol error, not a crash.
    const bad = await rpc("tools/call", { name: "list_projects", arguments: { limit: 1000 } });
    assert.equal(bad.body.error.code, -32602);

    // lastUsedAt was touched by the calls above.
    const touched = await prismaUnsafe.apiToken.findUniqueOrThrow({ where: { id: tokenId } });
    assert.ok(touched.lastUsedAt);

    // A demoted maker's token stops working at once.
    await prismaUnsafe.membership.updateMany({ where: { clerkUserId: "user-admin" }, data: { role: "MEMBER" } });
    assert.equal((await rpc("tools/list", {})).status, 401);
    await prismaUnsafe.membership.updateMany({ where: { clerkUserId: "user-admin" }, data: { role: "ADMIN", status: "SUSPENDED" } });
    assert.equal((await rpc("tools/list", {})).status, 401, "a suspended maker's token stops too");
    await prismaUnsafe.membership.updateMany({ where: { clerkUserId: "user-admin" }, data: { status: "ACTIVE" } });
    assert.equal((await rpc("tools/list", {})).status, 200);

    // A workspace whose plan lapses loses its tokens too, until it pays again.
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status: "CANCELED" } });
    assert.equal((await rpc("tools/list", {})).status, 401);
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status: "PAST_DUE" } });
    assert.equal((await rpc("tools/list", {})).status, 200, "the payment grace window still works");
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status: "ACTIVE" } });

    // The connector comes with every paid plan: a Free workspace's token stops, and comes back on a paid plan.
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { planTier: "FREE", status: "FREE", stripeSubscriptionId: null } });
    assert.equal((await rpc("tools/list", {})).status, 401, "the Free plan does not include the connector");
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { planTier: "SOLO", status: "ACTIVE", stripeSubscriptionId: "sub_mcp_a" } });
    assert.equal((await rpc("tools/list", {})).status, 200, "Production Engine does");
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { planTier: "PRODUCTION", stripeSubscriptionId: null } });
    assert.equal((await rpc("tools/list", {})).status, 200, "a workspace still on a retired plan keeps it");

    // Revoking kills it, and the list no longer shows it.
    const owner = await make(a.id, "user-owner", "Cursor");
    const revoked = await withTenant({ tenantId: a.id }, () => tokens.revokeApiToken(tokenId, "user-owner"));
    assert.equal(revoked, true);
    assert.equal((await rpc("tools/list", {})).status, 401);
    const left = await withTenant({ tenantId: a.id }, () => tokens.listApiTokens());
    assert.deepEqual(left.map((row) => row.name), ["Cursor"]);
    assert.equal(left[0]!.createdByEmail, "owner@a.test");
    assert.equal((await rpc("tools/list", {}, owner.token)).status, 200);

    // Workspace B cannot revoke workspace A's token.
    const crossRevoke = await withTenant({ tenantId: b.id }, () => tokens.revokeApiToken(owner.id, "x"));
    assert.equal(crossRevoke, false);
    assert.equal((await rpc("tools/list", {}, owner.token)).status, 200);

    // One connection is cut off past its per-minute budget; another is not.
    const { RATE_LIMITS } = await import("../../lib/rate-limit");
    await prismaUnsafe.apiRateLimit.createMany({
      data: Array.from({ length: RATE_LIMITS.mcp.maxRequests }, () => ({ ip: `mcp:${owner.id}`, action: RATE_LIMITS.mcp.action })),
    });
    const throttled = await rpc("tools/list", {}, owner.token);
    assert.equal(throttled.status, 429);
    assert.match(throttled.body.error.message, /Too many requests from this connection/);
    const other = await make(a.id, "user-owner", "Other");
    assert.equal((await rpc("tools/list", {}, other.token)).status, 200, "the limit is per connection, not per workspace");
  } finally {
    await db.stop();
  }
});
