import assert from "node:assert/strict";
import test from "node:test";
import { startDatabase } from "./helpers/ephemeral-db";

test("semantic booking matches obey tenant, deleted, shared and role boundaries before transmission", async () => {
  const db = await startDatabase();
  assert.ok(db, "a database is required for the search scope regression");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const previousFlag = process.env.PE_JEV_SEARCH_ENABLED;
  const previousKey = process.env.TYPESAFE_API_KEY;
  const originalFetch = globalThis.fetch;
  process.env.PE_JEV_SEARCH_ENABLED = "true";
  process.env.TYPESAFE_API_KEY = "synthetic-search-test";
  // AI runs only on something that pays for it; these test workspaces are comped.
  const previousBudgets = process.env.PE_AI_COMP_BUDGETS;
  process.env.PE_AI_COMP_BUDGETS = "jev-scope-a=5,jev-scope-b=5";
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { findBookingCandidates } = await import("../../lib/people/booking-candidates");
    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "jev-scope-a", name: "Search A", status: "ACTIVE" } });
    const other = await prismaUnsafe.tenant.create({ data: { slug: "jev-scope-b", name: "Search B", status: "ACTIVE" } });
    for (const [name, tenantId, isShared, deletedAt] of [
      ["Permitted technician", tenant.id, false, null],
      ["Other workspace technician", other.id, false, null],
      ["Deleted technician", tenant.id, false, new Date()],
      ["Shared technician", tenant.id, true, null],
    ] as const) {
      const person = await prismaUnsafe.person.create({ data: { tenantId, displayName: name, isShared, deletedAt, primaryEmail: "private@example.com" } });
      await prismaUnsafe.crewMember.create({ data: { tenantId, personId: person.id, name, role: "Gaffer", email: `${person.id}@example.com`, dayRateCents: 123456, notes: "Private record body" } });
    }
    await prismaUnsafe.person.create({ data: { tenantId: tenant.id, displayName: "Unbookable person" } });
    const sentTitles: string[] = [];
    globalThis.fetch = async (url, init) => {
      assert.equal(url, "https://api.typesafe.ai/v1/systemone");
      const wire = String(init?.body);
      assert.doesNotMatch(wire, /@example.com|123456|Private record body/);
      const request = JSON.parse(wire);
      for (const question of Object.values(request.questions) as Array<{ instructions: { candidate: { title: string } } }>) sentTitles.push(question.instructions.candidate.title);
      return Response.json({ model: "jev-1.13.0", answers: Object.fromEntries(Object.keys(request.questions).map(id => [id, { type: "noul", noul: 0.99 }])), usage: { input_tokens: 10, output_tokens: 0 } });
    };
    const search = (q: string) => withTenant({ tenantId: tenant.id, userId: "test-user", writable: true }, () => findBookingCandidates({ tenantId: tenant.id, role: "crew", q }));
    const semantic = await search("lighting department lead");
    assert.deepEqual(sentTitles, ["Permitted technician"]);
    assert.deepEqual(semantic.map(row => row.displayName), ["Permitted technician"]);
    globalThis.fetch = async () => { throw new Error("provider unavailable"); };
    assert.deepEqual((await search("Permitted technician")).map(row => row.displayName), ["Permitted technician"]);
    assert.deepEqual(await search("lighting department lead"), []);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousFlag === undefined) delete process.env.PE_JEV_SEARCH_ENABLED; else process.env.PE_JEV_SEARCH_ENABLED = previousFlag;
    if (previousKey === undefined) delete process.env.TYPESAFE_API_KEY; else process.env.TYPESAFE_API_KEY = previousKey;
    if (previousBudgets === undefined) delete process.env.PE_AI_COMP_BUDGETS; else process.env.PE_AI_COMP_BUDGETS = previousBudgets;
    await db.stop();
  }
});
