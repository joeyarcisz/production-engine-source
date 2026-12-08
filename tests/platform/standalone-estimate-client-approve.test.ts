/**
 * A standalone estimate (built on /app/estimates/new and sent on its own) has
 * no Brief and no bid scenario. The client portal renders Approve and Request
 * changes on every estimate link, but the response transaction only knew the
 * option-set shape: it threw "not attached to one client option set" for every
 * standalone token, so the client's Approve was a dead button and the studio
 * heard nothing.
 *
 * Standalone estimates now serialize on their own row and take the same
 * decision path: approve creates the project and seeds its budget, a second
 * approve is idempotent, and revise records the request. The option-set path
 * is unchanged; its proof is estimate-response-concurrency (CI Postgres).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("the response transaction locks the Estimate row when there is no Brief", () => {
  const source = read("lib/estimate-response.ts");
  assert.match(source, /SELECT "id" FROM "Estimate"[\s\S]*FOR UPDATE/, "a standalone decision needs its own serialization point");
  assert.doesNotMatch(source, /bidScenarios\.length !== 1/, "zero scenarios is a shape, not an error");
});

test("a standalone estimate can be approved, re-approved, and revised from its client link", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the standalone-approve proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { respondToEstimateOption, EstimateResponseError } = await import("../../lib/estimate-response");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "standalone-ok", name: "Standalone OK" } });
    await prismaUnsafe.tenantConfig.create({
      data: { tenantId: tenant.id, companyName: "Standalone OK", homeMarket: "Dallas, TX", documentNumberPrefix: "SO" },
    });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Northstar", isDefault: true } });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);

    let seq = 0;
    async function seedStandalone() {
      seq += 1;
      const token = seq.toString(16).padStart(64, "0");
      return prismaUnsafe.estimate.create({
        data: {
          tenantId: tenant.id,
          clientId: client.id,
          estimateNumber: `SO-${seq}`,
          title: "Northstar launch film",
          status: "SENT",
          totalCents: 450_000,
          viewToken: token,
          lineItems: {
            create: [{
              tenantId: tenant.id, name: "Director of Photography", category: "CREW", department: "Production",
              rateType: "DAY", unitRateCents: 225_000, quantity: 1, days: 2, lineTotalCents: 450_000, sortOrder: 0,
            }],
          },
          snapshots: { create: { tenantId: tenant.id, version: 1, reason: "GENERATED", payload: { standalone: true } } },
        },
        select: { id: true, viewToken: true },
      });
    }

    // Approve: the estimate is accepted, a project exists for the same client,
    // and it has a budget seeded from the estimate.
    const first = await seedStandalone();
    const approved = await asTenant(() => respondToEstimateOption({ token: first.viewToken!, action: "approve" }));
    assert.equal(approved.status, "ACCEPTED");
    assert.equal(approved.idempotent, false);
    assert.equal(approved.projectCreated, true);
    assert.ok(approved.projectId, "approval must create the production project");
    const estimateRow = await prismaUnsafe.estimate.findUniqueOrThrow({ where: { id: first.id } });
    assert.equal(estimateRow.status, "ACCEPTED");
    assert.equal(estimateRow.projectId, approved.projectId);
    assert.ok(estimateRow.clientRespondedAt, "the response time is recorded");
    const project = await prismaUnsafe.project.findUniqueOrThrow({ where: { id: approved.projectId! } });
    assert.equal(project.clientId, client.id);
    assert.equal(project.briefId, null, "a standalone approval invents no Brief");
    assert.equal(project.name, "Northstar launch film");
    assert.ok(await prismaUnsafe.projectBudget.findFirst({ where: { projectId: project.id } }), "the accepted estimate seeds the project budget");
    assert.ok(
      await prismaUnsafe.estimateSnapshot.findFirst({ where: { estimateId: first.id, reason: "CLIENT_APPROVED" } }),
      "the approval is snapshotted like an option-set approval",
    );

    // Approve again: same project, no second one.
    const again = await asTenant(() => respondToEstimateOption({ token: first.viewToken!, action: "approve" }));
    assert.equal(again.idempotent, true);
    assert.equal(again.projectId, approved.projectId);
    assert.equal(await prismaUnsafe.project.count({ where: { tenantId: tenant.id } }), 1);

    // Revise on an open standalone estimate records the request.
    const second = await seedStandalone();
    const revised = await asTenant(() =>
      respondToEstimateOption({ token: second.viewToken!, action: "revise", message: "Drop the second shoot day." }),
    );
    assert.equal(revised.status, "REVISION_REQUESTED");
    assert.equal((await prismaUnsafe.estimate.findUniqueOrThrow({ where: { id: second.id } })).status, "REVISION_REQUESTED");

    // A token nobody issued is still not found.
    await assert.rejects(
      asTenant(() => respondToEstimateOption({ token: "f".repeat(64), action: "approve" })),
      (error: unknown) => error instanceof EstimateResponseError && error.code === "NOT_FOUND",
    );
  } finally {
    await db.stop();
  }
});
