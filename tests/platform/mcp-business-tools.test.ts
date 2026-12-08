/**
 * The business-question MCP tools (lib/mcp/business-tools.ts) on a small
 * fixture: each returns sensible cents plus display, soft-deleted projects
 * stay out, and another workspace never answers.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

const DAY = 24 * 60 * 60 * 1000;

test("the business tools answer from one workspace and skip deleted projects", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the business tools proof could not start a database; do not skip it in CI.");
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { buildBusinessTools } = await import("../../lib/mcp/business-tools");

    const a = await prismaUnsafe.tenant.create({ data: { slug: "biz-a", status: "ACTIVE", name: "Studio A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "biz-b", status: "ACTIVE", name: "Studio B" } });
    await prismaUnsafe.tenantConfig.create({ data: { tenantId: a.id, companyName: "Studio A", homeMarket: "Austin", documentNumberPrefix: "AA", ianaTimezone: "America/Chicago" } });

    const clientA = await prismaUnsafe.client.create({ data: { tenantId: a.id, name: "Acme Foods" } });
    const clientB = await prismaUnsafe.client.create({ data: { tenantId: b.id, name: "Other Co" } });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: a.id, clientId: clientA.id, name: "Spring Spot", status: "production" },
    });
    const gone = await prismaUnsafe.project.create({
      data: { tenantId: a.id, clientId: clientA.id, name: "Deleted Spot", deletedAt: new Date() },
    });
    const theirs = await prismaUnsafe.project.create({ data: { tenantId: b.id, clientId: clientB.id, name: "Secret Spot" } });

    const budget = await prismaUnsafe.projectBudget.create({
      data: { tenantId: a.id, projectId: project.id, contractedBaseCents: 1_000_000 },
    });
    await prismaUnsafe.budgetLineItem.createMany({
      data: [
        // Estimate $3,000, actual $3,500: $500 over.
        { tenantId: a.id, budgetId: budget.id, category: "B", description: "DP", unitRateCents: 150_000, days: 2, actualCents: 350_000 },
        { tenantId: a.id, budgetId: budget.id, category: "G", description: "Camera package", unitRateCents: 100_000, rateType: "FLAT" },
      ],
    });

    const late = new Date(Date.now() - 3 * DAY);
    const soon = new Date(Date.now() + 2 * DAY);
    await prismaUnsafe.deliverable.createMany({
      data: [
        { tenantId: a.id, projectId: project.id, title: "Hero 30", status: "IN_EDIT", dueDate: late },
        { tenantId: a.id, projectId: project.id, title: "Cutdown 15", status: "IN_REVIEW", dueDate: soon },
        { tenantId: a.id, projectId: gone.id, title: "Ghost cut", status: "IN_EDIT", dueDate: late },
      ],
    });
    await prismaUnsafe.deliverable.create({
      data: { tenantId: b.id, projectId: theirs.id, title: "Secret cut", status: "IN_EDIT", dueDate: late },
    });

    const contact = await prismaUnsafe.contact.create({ data: { tenantId: a.id, name: "Pat Producer" } });
    await prismaUnsafe.clientInvoice.create({
      data: {
        tenantId: a.id,
        number: "INV-1",
        projectId: project.id,
        contactId: contact.id,
        status: "sent",
        subtotalCents: 250_000,
        totalCents: 250_000,
        issuedAt: new Date(Date.now() - 60 * DAY),
        dueAt: new Date(Date.now() - 30 * DAY),
      },
    });

    await prismaUnsafe.opportunity.createMany({
      data: [
        { tenantId: a.id, title: "Beverage spot", stage: "PROPOSAL", valueLowCents: 1_000_000, valueHighCents: 2_000_000 },
        { tenantId: a.id, title: "Old win", stage: "WON", valueLowCents: 500_000 },
        { tenantId: a.id, title: "Deleted bid", stage: "PROPOSAL", valueLowCents: 900_000, deletedAt: new Date() },
        { tenantId: b.id, title: "Secret bid", stage: "PROPOSAL", valueLowCents: 700_000 },
      ],
    });

    const principal = { tokenId: "t", tenantId: a.id, tenantName: "Studio A", userId: "u", email: "a@a.test", role: "ADMIN", access: "read" };
    const run = (name: string, args: Record<string, unknown> = {}) => {
      const tool = buildBusinessTools(principal).find((entry) => entry.name === name);
      assert.ok(tool, `${name} is registered`);
      assert.ok(!tool.writes, `${name} is read-only`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tool output is asserted field by field
      return withTenant({ tenantId: a.id }, () => tool.run(args)) as Promise<Record<string, any>>;
    };

    // budget_status
    const status = await run("budget_status", { projectId: project.id });
    assert.equal(status.estimated.amount, 400_000);
    assert.equal(status.estimated.display, "$4,000.00");
    assert.equal(status.actual.amount, 350_000);
    assert.equal(status.linesMostOverBudget[0].description, "DP");
    assert.equal(status.linesMostOverBudget[0].over.amount, 50_000);
    assert.equal(typeof status.confidence.scoreOutOf100, "number");
    assert.equal(status.confidence.score, undefined);
    assert.equal(status.burn?.projectedVsBudget, undefined);
    await assert.rejects(run("budget_status", { projectId: gone.id }), /No project/);
    await assert.rejects(run("budget_status", { projectId: theirs.id }), /No project/);

    // deliverables_status
    const deliverables = await run("deliverables_status");
    assert.equal(deliverables.timeZone, "America/Chicago");
    assert.deepEqual(deliverables.late.map((row: { title: string }) => row.title), ["Hero 30"]);
    assert.deepEqual(deliverables.dueSoon.map((row: { title: string }) => row.title), ["Cutdown 15"]);
    assert.equal(deliverables.counts.total, 2, "deleted and other-workspace deliverables stay out");
    assert.match(deliverables.late[0].due, /^\d{4}-\d{2}-\d{2}$/);

    // money_snapshot
    const snapshot = await run("money_snapshot");
    assert.equal(snapshot.owedToUs.total.amount, 250_000);
    assert.equal(snapshot.owedToUs.invoices[0].number, "INV-1");
    assert.ok(snapshot.owedToUs.invoices[0].daysPastDue >= 29);
    assert.equal(snapshot.weOwe.total.amount, 0);
    assert.equal(snapshot.backlog.projects.some((row: { name: string }) => row.name === "Deleted Spot"), false);

    // pipeline
    const pipeline = await run("pipeline");
    assert.equal(pipeline.openCount, 1);
    assert.equal(pipeline.opportunities[0].title, "Beverage spot");
    assert.equal(pipeline.opportunities[0].stage, "Bidding");
    assert.equal(pipeline.totalEstimated.amount, 1_500_000);
    assert.equal(pipeline.totalWeighted.amount, 525_000);
  } finally {
    await db.stop();
  }
});
