/**
 * The MCP estimator tools against a real (pglite) database. The model gateway
 * is a mocked fetch that holds the background run open until released, then
 * fails it the way estimate-draft-failure.integration.test.ts does, so the
 * run's reset path is real. A "completed" run is represented by seeding the
 * scenario, estimate and lines the run would have written, on a separate brief.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { startDatabase } from "./helpers/ephemeral-db";

test("start_estimate and get_estimate: tenant, plan, timing and result shape", async (t) => {
  const db = await startDatabase();
  assert.ok(db, "the estimator tools proof requires a runnable database; never skip");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.NEXT_PUBLIC_APP_URL = "https://production-engine.test";
  const previousKey = process.env.AI_GATEWAY_API_KEY;
  process.env.AI_GATEWAY_API_KEY = "synthetic-test-key";
  // AI runs only on something that pays for it; these test workspaces are comped.
  const previousBudgets = process.env.PE_AI_COMP_BUDGETS;
  process.env.PE_AI_COMP_BUDGETS = "est-a=5,est-b=5";

  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let providerCalls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    providerCalls += 1;
    await gate;
    return Response.json({ error: { message: "Synthetic provider unavailable", type: "authentication_error" } }, { status: 401 });
  });

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { buildEstimatorTools } = await import("../../lib/mcp/estimator-tools");
    const { McpParamsError, McpToolError } = await import("../../lib/mcp/protocol");

    const a = await prismaUnsafe.tenant.create({ data: { slug: "est-a", status: "ACTIVE", name: "Studio A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "est-b", status: "ACTIVE", name: "Studio B" } });
    const dead = await prismaUnsafe.tenant.create({ data: { slug: "est-dead", status: "CANCELED", name: "Studio Dead" } });
    const suspended = await prismaUnsafe.tenant.create({ data: { slug: "est-susp", status: "SUSPENDED", name: "Studio Susp" } });
    await prismaUnsafe.authUser.create({ data: { id: "est-admin", email: "admin@a.test", name: "Ada Admin", passwordHash: "unused" } });

    const principalFor = (tenant: { id: string; name: string }) => ({
      tokenId: "tok",
      tenantId: tenant.id,
      tenantName: tenant.name,
      userId: "est-admin",
      email: "admin@a.test",
      role: "ADMIN",
      access: "read",
    });
    // The route's scope: read-only.
    const asRoute = <T>(tenant: { id: string; name: string }, fn: () => Promise<T>) =>
      withTenant({ tenantId: tenant.id, tenantName: tenant.name, userId: "est-admin", role: "ADMIN", writable: false }, fn);
    const tools = (tenant: { id: string; name: string }) =>
      Object.fromEntries(buildEstimatorTools(principalFor(tenant)).map((tool) => [tool.name, tool]));

    const ta = tools(a);
    assert.equal(ta.start_estimate.writes, true);
    assert.equal(ta.get_estimate.writes, undefined);

    // Invalid args.
    await assert.rejects(asRoute(a, () => ta.start_estimate.run({})), McpParamsError);
    await assert.rejects(asRoute(a, () => ta.start_estimate.run({ brief: "too short" })), McpParamsError);
    await assert.rejects(asRoute(a, () => ta.start_estimate.run({ brief: "x".repeat(8001) })), McpParamsError);
    await assert.rejects(asRoute(a, () => ta.start_estimate.run({ brief: 42 })), McpParamsError);
    await assert.rejects(asRoute(a, () => ta.get_estimate.run({})), McpParamsError);
    assert.equal(providerCalls, 0);

    // Start: creates the brief in the right tenant and returns while the run is still held.
    const started = (await asRoute(a, () =>
      ta.start_estimate.run({
        brief: "A 60 second product spot for a coffee brand, two shoot days in Austin, small crew, one hero location.",
        clientName: "Bean Co",
      }),
    )) as { briefId: string; status: string; url: string; message: string };
    assert.equal(started.status, "analyzing");
    assert.equal(started.url, `https://production-engine.test/app/project-engine/briefs/${started.briefId}`);
    assert.match(started.message, /few minutes/);
    assert.match(started.message, /get_estimate/);
    const row = await prismaUnsafe.brief.findUniqueOrThrow({ where: { id: started.briefId } });
    assert.equal(row.tenantId, a.id);
    assert.equal(row.status, "analyzing");
    assert.equal(row.clientName, "Bean Co");
    assert.equal(row.createdById, "est-admin");

    // While the run is open: analyzing.
    const midway = (await asRoute(a, () => ta.get_estimate.run({ briefId: started.briefId }))) as { status: string };
    assert.equal(midway.status, "analyzing");

    // Release the held model call: the run fails and the app's reset puts the brief back to draft.
    release();
    for (let i = 0; i < 100; i += 1) {
      const current = await prismaUnsafe.brief.findUniqueOrThrow({ where: { id: started.briefId } });
      if (current.status === "draft") break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(providerCalls > 0, "the run must reach the model transport");
    const failed = (await asRoute(a, () => ta.get_estimate.run({ briefId: started.briefId }))) as { status: string; message: string };
    assert.equal(failed.status, "failed");

    // A finished run: seed what it writes, on its own brief.
    const seeded = await withTenant({ tenantId: a.id, writable: true }, async () => {
      const client = await prisma.client.create({ data: { tenantId: a.id, name: "Seed client" } });
      const brief = await prisma.brief.create({
        data: { tenantId: a.id, clientId: client.id, title: "Seeded", rawText: "Seeded brief text for a finished run.", status: "ready" },
      });
      const estimate = await prisma.estimate.create({
        data: { tenantId: a.id, briefId: brief.id, clientId: client.id, title: "Seeded estimate", estimateNumber: "EST-1", totalCents: 1_234_500 },
      });
      await prisma.estimateLineItem.createMany({
        data: [
          { tenantId: a.id, estimateId: estimate.id, name: "DP", category: "CREW", rateType: "DAY", unitRateCents: 200_000, days: 2, lineTotalCents: 400_000 },
          { tenantId: a.id, estimateId: estimate.id, name: "Camera", category: "GEAR", rateType: "DAY", unitRateCents: 100_000, days: 2, lineTotalCents: 200_000 },
          { tenantId: a.id, estimateId: estimate.id, name: "Gaffer", category: "CREW", rateType: "DAY", unitRateCents: 100_000, days: 2, lineTotalCents: 200_000 },
        ],
      });
      await prisma.bidScenario.create({
        data: { tenantId: a.id, briefId: brief.id, label: "B", title: "Recommended", estimateId: estimate.id, totalCents: 1_234_500 },
      });
      return brief;
    });
    const ready = (await asRoute(a, () => ta.get_estimate.run({ briefId: seeded.id }))) as {
      status: string;
      url: string;
      scenarios: { label: string; total: { amount: number; display: string }; topLineGroups: { group: string; total: { amount: number } }[] }[];
    };
    assert.equal(ready.status, "ready");
    assert.equal(ready.url, `https://production-engine.test/app/project-engine/briefs/${seeded.id}`);
    assert.equal(ready.scenarios[0].label, "B");
    assert.equal(ready.scenarios[0].total.amount, 1_234_500);
    assert.equal(ready.scenarios[0].total.display, "$12,345.00");
    assert.equal(ready.scenarios[0].topLineGroups[0].group, "Production Crew");
    assert.equal(ready.scenarios[0].topLineGroups[1].group, "Equipment");
    assert.equal(ready.scenarios[0].topLineGroups[0].total.amount, 600_000);

    // Another tenant's brief is not found, in both directions.
    const tb = tools(b);
    await assert.rejects(asRoute(b, () => tb.get_estimate.run({ briefId: seeded.id })), McpToolError);
    await assert.rejects(asRoute(b, () => tb.get_estimate.run({ briefId: seeded.id })), /No brief with id/);

    // Canceled and suspended plans are refused, and nothing is written or run.
    const callsBefore = providerCalls;
    for (const tenant of [dead, suspended]) {
      const blocked = tools(tenant);
      await assert.rejects(
        asRoute(tenant, () => blocked.start_estimate.run({ brief: "A perfectly reasonable brief that should never be saved." })),
        (error: unknown) => error instanceof McpToolError && /plan is not active/.test(error.message),
      );
      assert.equal(await prismaUnsafe.brief.count({ where: { tenantId: tenant.id } }), 0);
    }
    assert.equal(providerCalls, callsBefore);

    // Two runs already pricing: a third is refused before anything is written.
    const okBrief = "A 30 second spot for a running shoe, one shoot day in Dallas, small crew, two locations.";
    await prismaUnsafe.brief.createMany({
      data: [1, 2].map((n) => ({ tenantId: a.id, clientId: seeded.clientId, title: `Running ${n}`, rawText: okBrief, status: "analyzing" as const })),
    });
    const briefsBefore = await prismaUnsafe.brief.count({ where: { tenantId: a.id } });
    await assert.rejects(
      asRoute(a, () => ta.start_estimate.run({ brief: okBrief })),
      (error: unknown) => error instanceof McpToolError && /already pricing two briefs/.test(error.message),
    );
    assert.equal(await prismaUnsafe.brief.count({ where: { tenantId: a.id } }), briefsBefore);
    await prismaUnsafe.brief.updateMany({ where: { tenantId: a.id, status: "analyzing" }, data: { status: "draft" } });

    // The hourly cap per workspace: past it, refused, and nothing is written.
    const { RATE_LIMITS } = await import("../../lib/rate-limit");
    await prismaUnsafe.apiRateLimit.createMany({
      data: Array.from({ length: RATE_LIMITS.mcpEstimate.maxRequests }, () => ({
        ip: `mcp_estimate:${a.id}`,
        action: RATE_LIMITS.mcpEstimate.action,
      })),
    });
    await assert.rejects(
      asRoute(a, () => ta.start_estimate.run({ brief: okBrief })),
      (error: unknown) => error instanceof McpToolError && /most estimates allowed from an assistant in an hour/.test(error.message),
    );
    assert.equal(await prismaUnsafe.brief.count({ where: { tenantId: a.id } }), briefsBefore);
    assert.equal(providerCalls, callsBefore);
  } finally {
    release();
    if (previousKey === undefined) delete process.env.AI_GATEWAY_API_KEY;
    else process.env.AI_GATEWAY_API_KEY = previousKey;
    if (previousBudgets === undefined) delete process.env.PE_AI_COMP_BUDGETS;
    else process.env.PE_AI_COMP_BUDGETS = previousBudgets;
    await db.stop();
  }
});
