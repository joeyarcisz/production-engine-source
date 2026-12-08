import assert from "node:assert/strict";
import { test } from "node:test";
import { startDatabase } from "./helpers/ephemeral-db";

// EV-044 service adapter: real persisted brief, failed provider transport,
// and the same reset service used by the background route. This does not
// exercise Next's after() scheduling or certify retries after a process kill.
test("failed New Intake generation preserves the brief and resets it to draft", async (t) => {
  const db = await startDatabase();
  assert.ok(db, "the failure-state fixture requires an isolated database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const previousKey = process.env.AI_GATEWAY_API_KEY;
  process.env.AI_GATEWAY_API_KEY = "synthetic-test-key";
  let providerCalls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    providerCalls += 1;
    return Response.json(
      { error: { message: "Synthetic provider unavailable", type: "authentication_error" } },
      { status: 401 },
    );
  });

  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { runEstimateDraft, resetBriefAfterFailedEstimateDraft } =
    await import("../../lib/project-engine/estimate-draft-run");
  try {
    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "draft-failure", name: "Synthetic studio" },
    });
    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({ data: { name: "Synthetic client", tenantId: tenant.id } });
      const brief = await prisma.brief.create({
        data: {
          tenantId: tenant.id,
          clientId: client.id,
          title: "Synthetic provider failure",
          rawText: "One interview and product coverage, one day, one short film.",
          status: "analyzing",
        },
      });
      const user = {
        id: "synthetic-producer", email: "producer@example.test", name: "Producer",
        role: "admin", permissions: [], dashboardVariant: null,
        producerOsEnabled: true, tenantId: tenant.id, accessibleProjectIds: null,
      };
      await assert.rejects(
        runEstimateDraft({ briefId: brief.id, user }),
        { name: "GatewayAuthenticationError", message: /Unauthenticated request to AI Gateway/ },
      );
      assert.ok(providerCalls > 0, "must reach the controlled provider transport");
      await resetBriefAfterFailedEstimateDraft(brief.id, "synthetic-background-test");

      const saved = await prisma.brief.findFirstOrThrow({ where: { id: brief.id } });
      assert.equal(saved.status, "draft");
      assert.equal(saved.rawText, brief.rawText);
      assert.equal(saved.clientId, client.id);
      assert.equal(await prisma.scopeSnapshot.count({ where: { briefId: brief.id } }), 0);
      assert.equal(await prisma.estimate.count({ where: { briefId: brief.id } }), 0);
    });
  } finally {
    if (previousKey === undefined) delete process.env.AI_GATEWAY_API_KEY;
    else process.env.AI_GATEWAY_API_KEY = previousKey;
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
