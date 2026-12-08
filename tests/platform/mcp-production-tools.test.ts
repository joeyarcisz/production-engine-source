/**
 * The MCP production tools (daily_brief, job_health, shoot_day, crew_status)
 * against a real database: sensible data, no soft-deleted project, and no
 * other workspace's rows.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("production MCP tools answer from this workspace only and skip deleted projects", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the production tools proof could not start a database; do not skip it in CI.");
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { buildProductionTools, plainText } = await import("../../lib/mcp/production-tools");
    const { McpToolError } = await import("../../lib/mcp/protocol");

    const a = await prismaUnsafe.tenant.create({ data: { slug: "pt-a", status: "ACTIVE", name: "Studio A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "pt-b", status: "ACTIVE", name: "Studio B" } });
    await prismaUnsafe.tenantConfig.create({ data: { tenantId: a.id, ianaTimezone: "America/Chicago", companyName: "Studio A", homeMarket: "Austin", documentNumberPrefix: "PT" } });

    const clientA = await prismaUnsafe.client.create({ data: { tenantId: a.id, name: "Acme" } });
    const clientB = await prismaUnsafe.client.create({ data: { tenantId: b.id, name: "Other" } });
    const mkProject = (tenantId: string, name: string, extra: { deletedAt?: Date } = {}) =>
      prismaUnsafe.project.create({
        data: { tenantId, clientId: tenantId === a.id ? clientA.id : clientB.id, name, status: "pre_production", ...extra },
      });
    const spot = await mkProject(a.id, "Spring Spot");
    const gone = await mkProject(a.id, "Deleted Job", { deletedAt: new Date() });
    const secret = await mkProject(b.id, "Secret Job");

    // Two days back for "overdue": the app judges due dates in the workspace zone,
    // so one UTC day back is still today for a few hours after UTC midnight.
    const noon = (offsetDays: number) => {
      const d = new Date();
      d.setUTCHours(12, 0, 0, 0);
      d.setUTCDate(d.getUTCDate() + offsetDays);
      return d;
    };
    for (const [tenantId, projectId, name] of [
      [a.id, spot.id, "Alpha Lot"],
      [a.id, gone.id, "Ghost Lot"],
      [b.id, secret.id, "Secret Lot"],
    ] as const) {
      const day = await prismaUnsafe.scheduleDay.create({
        data: { tenantId, projectId, date: noon(2), startTime: "07:00", locationName: name },
      });
      await prismaUnsafe.scheduleCrewAssignment.create({
        data: { tenantId, scheduleDayId: day.id, name: `${name} DP`, role: "DP", callTime: "06:30" },
      });
      const board = await prismaUnsafe.taskBoard.create({ data: { tenantId, projectId } });
      await prismaUnsafe.task.create({
        data: { tenantId, boardId: board.id, title: `${name} task`, dueDate: noon(1) },
      });
      await prismaUnsafe.deliverable.create({
        data: { tenantId, projectId, title: `${name} cut`, dueDate: noon(-2), status: "IN_EDIT" },
      });
      await prismaUnsafe.reimbursableExpense.create({
        data: {
          tenantId,
          projectId,
          description: `${name} gas`,
          amountCents: 4550,
          paidByName: "Jordan",
        },
      });
    }

    const principal = (tenantId: string, tenantName: string) =>
      ({ tenantId, tenantName, userId: "u", email: "a@a.test", role: "ADMIN", access: "full" }) as never;
    const call = async (tenantId: string, name: string, args: Record<string, unknown> = {}) => {
      const tool = buildProductionTools(principal(tenantId, "x")).find((entry) => entry.name === name)!;
      assert.ok(tool, `${name} exists`);
      assert.notEqual(tool.writes, true);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- results are asserted field by field
      return withTenant({ tenantId, writable: false }, () => tool.run(args)) as Promise<any>;
    };

    assert.deepEqual(
      buildProductionTools(principal(a.id, "x")).map((tool) => tool.name),
      ["daily_brief", "job_health", "shoot_day", "crew_status"],
    );

    // daily_brief
    const brief = await call(a.id, "daily_brief");
    assert.equal(brief.timeZone, "America/Chicago");
    assert.deepEqual(brief.shootDays.map((d: { location: string }) => d.location), ["Alpha Lot"]);
    assert.deepEqual(brief.tasks.map((r: { title: string }) => r.title), ["Alpha Lot task"]);
    assert.equal(brief.deliverables.length, 1);
    assert.equal(brief.deliverables[0].overdue, true);
    assert.equal(brief.deliverables[0].status, "In edit");
    assert.ok(!JSON.stringify(brief).includes("Ghost"), "deleted project excluded");
    assert.ok(!JSON.stringify(brief).includes("Secret"), "other workspace excluded");
    await assert.rejects(call(a.id, "daily_brief", { days: 30 }), /days must be/);

    // job_health wording
    assert.equal(plainText("Northstar Hero Film is IN_REVIEW"), "Northstar Hero Film is in review");
    assert.equal(plainText(":30 Broadcast Master is NOT_STARTED"), ":30 Broadcast Master is not started");
    assert.equal(plainText("Permit is not confirmed yet may affect scope_bid"), "Permit is not confirmed yet may affect bid and scope");
    assert.equal(plainText("COI may affect shoot"), "COI may affect the shoot");

    // job_health
    const health = await call(a.id, "job_health", { projectId: spot.id });
    assert.equal(health.project.name, "Spring Spot");
    assert.equal(typeof health.status, "string");
    assert.ok(Array.isArray(health.readinessGaps.data));
    const healthStrings: string[] = [];
    JSON.stringify(health, (_k, v) => (typeof v === "string" && healthStrings.push(v), v));
    for (const str of healthStrings) {
      assert.doesNotMatch(str, /\b[A-Z]{2,}_[A-Z_]+\b/, str);
      assert.doesNotMatch(str, /may affect [a-z]+_[a-z]+/, str);
    }
    for (const gap of health.readinessGaps.data) {
      assert.equal(new Set(gap.blockedBy).size, gap.blockedBy.length);
      assert.equal(new Set(gap.missing).size, gap.missing.length);
    }
    assert.ok(!JSON.stringify(brief).includes("expiresAt"), "no raw UTC instants in the brief");
    for (const id of [gone.id, secret.id]) {
      await assert.rejects(call(a.id, "job_health", { projectId: id }), McpToolError);
    }

    // shoot_day
    const day = await call(a.id, "shoot_day", { projectId: spot.id });
    assert.equal(day.location.name, "Alpha Lot");
    assert.equal(day.callTime, "07:00");
    assert.equal(day.callSheet.status, "No call sheet yet");
    assert.deepEqual(day.crew.data, [{ name: "Alpha Lot DP", role: "DP", callTime: "06:30" }]);
    const byDate = await call(a.id, "shoot_day", { projectId: spot.id, date: day.date });
    assert.equal(byDate.scheduleDayId, day.scheduleDayId);
    await assert.rejects(call(a.id, "shoot_day", { projectId: spot.id, date: "2001-01-01" }), McpToolError);
    await assert.rejects(call(a.id, "shoot_day", { projectId: gone.id }), McpToolError);
    await assert.rejects(call(a.id, "shoot_day", { projectId: secret.id }), McpToolError);

    // crew_status
    const crew = await call(a.id, "crew_status", { projectId: spot.id });
    assert.equal(crew.owedToCrew.total.amount, 4550);
    assert.equal(crew.owedToCrew.total.display, "$45.50");
    assert.equal(crew.owedToCrew.people.data[0].name, "Jordan");
    await assert.rejects(call(a.id, "crew_status", { projectId: secret.id }), McpToolError);
    await assert.rejects(call(a.id, "crew_status", { projectId: gone.id }), McpToolError);

    // The other workspace sees only its own.
    const theirs = await call(b.id, "daily_brief");
    assert.deepEqual(theirs.shootDays.map((d: { location: string }) => d.location), ["Secret Lot"]);
  } finally {
    await db.stop();
  }
});
