import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";

function realPostgresUrl(): string {
  const url =
    process.env.TEST_CONCURRENCY_DATABASE_URL ??
    process.env.TEST_DATABASE_URL;
  assert.ok(
    url,
    "project budget lock integration requires TEST_CONCURRENCY_DATABASE_URL or TEST_DATABASE_URL for real Postgres",
  );
  return url;
}

let tenantId = "";
let projectId = "";
let estimateOneId = "";
let estimateTwoId = "";

before(async () => {
  const url = realPostgresUrl();
  process.env.POSTGRES_PRISMA_URL = url;
  process.env.POSTGRES_URL_NON_POOLING = url;
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: { ...process.env, POSTGRES_PRISMA_URL: url, POSTGRES_URL_NON_POOLING: url },
    stdio: "pipe",
  });
  const { prismaUnsafe } = await import("../../lib/prisma");
  const suffix = Date.now().toString(36);
  const tenant = await prismaUnsafe.tenant.create({
    data: { slug: `budget-lock-${suffix}`, name: "Budget lock proof" },
  });
  tenantId = tenant.id;
  const client = await prismaUnsafe.client.create({
    data: { tenantId, name: "Budget lock client" },
  });
  const project = await prismaUnsafe.project.create({
    data: { tenantId, clientId: client.id, name: "Locked project" },
  });
  projectId = project.id;
  const estimateOne = await prismaUnsafe.estimate.create({
    data: {
      tenantId,
      clientId: client.id,
      title: "Accepted option one",
      estimateNumber: "LOCK-001",
      totalCents: 10_001,
      lineItems: {
        create: {
          tenantId,
          name: "Taxable camera package",
          category: "GEAR",
          rateType: "FLAT",
          unitRateCents: 10_001,
          lineTotalCents: 10_001,
          taxable: true,
        },
      },
    },
    include: { lineItems: true },
  });
  const estimateTwo = await prismaUnsafe.estimate.create({
    data: {
      tenantId,
      clientId: client.id,
      title: "Accepted revision",
      estimateNumber: "LOCK-002",
      totalCents: 12_500,
      lineItems: {
        create: {
          tenantId,
          name: "Revised camera package",
          category: "GEAR",
          rateType: "FLAT",
          unitRateCents: 12_500,
          lineTotalCents: 12_500,
          taxable: false,
        },
      },
    },
    include: { lineItems: true },
  });
  estimateOneId = estimateOne.id;
  estimateTwoId = estimateTwo.id;
});

after(async () => {
  const { deleteTenant } = await import("../../scripts/delete-tenant");
  const { prismaUnsafe } = await import("../../lib/prisma");
  if (tenantId) await deleteTenant(tenantId);
  await prismaUnsafe.$disconnect();
});

test("acceptance locks source identity, cents, lines, and taxable state idempotently", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const {
    budgetBaselineIsLocked,
    seedOperationalProjectBudgetFromEstimate,
  } = await import("../../lib/estimate-budget");

  const first = await withTenant({ tenantId }, () =>
    prisma.$transaction(async (tx) => {
      const estimate = await tx.estimate.findFirstOrThrow({
        where: { id: estimateOneId },
        include: { lineItems: true },
      });
      return seedOperationalProjectBudgetFromEstimate(tx, {
        tenantId,
        projectId,
        estimate,
        lineItems: estimate.lineItems,
      });
    }),
  );
  assert.equal(first.baselineLocked, true);
  assert.equal(first.acceptedEstimateId, estimateOneId);

  const persistedOne = await withTenant({ tenantId }, () =>
    prisma.projectBudget.findFirstOrThrow({
      where: { projectId },
      include: { lineItems: { orderBy: { sortOrder: "asc" } } },
    }),
  );
  assert.equal(persistedOne.contractedBaseCents, 10_001);
  assert.equal(persistedOne.acceptedEstimateId, estimateOneId);
  assert.ok(persistedOne.baselineLockedAt);
  assert.equal(budgetBaselineIsLocked(persistedOne), true);
  assert.equal(persistedOne.lineItems.length, 1);
  assert.equal(persistedOne.lineItems[0].taxable, true);
  const originalLineId = persistedOne.lineItems[0].id;

  const replay = await withTenant({ tenantId }, () =>
    prisma.$transaction(async (tx) => {
      const estimate = await tx.estimate.findFirstOrThrow({
        where: { id: estimateOneId },
        include: { lineItems: true },
      });
      return seedOperationalProjectBudgetFromEstimate(tx, {
        tenantId,
        projectId,
        estimate,
        lineItems: estimate.lineItems,
      });
    }),
  );
  assert.equal(replay.supersededAcceptedEstimate, false);
  const replayedLine = await withTenant({ tenantId }, () =>
    prisma.budgetLineItem.findFirstOrThrow({ where: { budgetId: persistedOne.id } }),
  );
  assert.equal(replayedLine.id, originalLineId, "same-approval replay must not churn baseline evidence");

  const revised = await withTenant({ tenantId }, () =>
    prisma.$transaction(async (tx) => {
      const estimate = await tx.estimate.findFirstOrThrow({
        where: { id: estimateTwoId },
        include: { lineItems: true },
      });
      return seedOperationalProjectBudgetFromEstimate(tx, {
        tenantId,
        projectId,
        estimate,
        lineItems: estimate.lineItems,
      });
    }),
  );
  assert.equal(revised.supersededAcceptedEstimate, true);
  const persistedTwo = await withTenant({ tenantId }, () =>
    prisma.projectBudget.findFirstOrThrow({
      where: { projectId },
      include: { lineItems: true },
    }),
  );
  assert.equal(persistedTwo.acceptedEstimateId, estimateTwoId);
  assert.equal(persistedTwo.contractedBaseCents, 12_500);
  assert.equal(persistedTwo.lineItems.length, 1);
  assert.equal(persistedTwo.lineItems[0].description, "Revised camera package");
  assert.equal(persistedTwo.lineItems[0].taxable, false);
});

test("every baseline mutation adapter returns a 409 guard", () => {
  const files = [
    "app/api/production/projects/[id]/budget/route.ts",
    "app/api/production/projects/[id]/budget/items/route.ts",
    "app/api/production/projects/[id]/budget/items/[itemId]/route.ts",
    "app/api/production/projects/[id]/budget/import/route.ts",
    "app/api/production/projects/[id]/budget/import-excel/route.ts",
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /budgetBaselineIsLocked/);
    assert.match(source, /status:\s*409/);
  }
});
