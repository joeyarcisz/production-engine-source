/**
 * The Calendar's example holds.
 *
 * lib/example-project-seed.ts's guided walkthrough is a COMPLETED job dated
 * Aug 2026, so it never shows on the Calendar's current or next week. A brand
 * new workspace opened Production, Calendar to an empty grid. This pins the
 * separate fixture in lib/example-calendar-seed.ts that fixes that: a hold
 * ladder dated relative to whenever the seed actually runs, including a
 * same-date collision between a first hold and a second hold from two
 * different clients.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";
import { exampleCalendarWeekStart } from "../../lib/example-calendar-seed";
import { EXAMPLE_ID_PREFIX, isExampleRecordId } from "../../lib/example-project";

const ALL_HOLD_STATUSES = ["pencil", "first_hold", "second_hold", "confirmed", "released"] as const;

test("exampleCalendarWeekStart: UTC Monday on or before `now`, the Calendar's own math", () => {
  // Sunday: the Monday six days earlier.
  assert.equal(
    exampleCalendarWeekStart(new Date("2026-09-20T15:00:00Z")).toISOString(),
    "2026-09-14T00:00:00.000Z",
  );
  // Monday: itself, snapped to UTC midnight.
  assert.equal(
    exampleCalendarWeekStart(new Date("2026-09-14T09:00:00Z")).toISOString(),
    "2026-09-14T00:00:00.000Z",
  );
  // Midweek (a Wednesday): the Monday two days earlier.
  assert.equal(
    exampleCalendarWeekStart(new Date("2026-09-16T23:59:00Z")).toISOString(),
    "2026-09-14T00:00:00.000Z",
  );
});

test("the Calendar's example holds", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { seedExampleProjectForTenant, seedExampleCalendarHoldsForTenant } = await import(
      "../../lib/example-project-seed"
    );

    let tenantSeq = 0;
    async function makeTenant() {
      tenantSeq += 1;
      return prisma.tenant.create({
        data: { slug: `cal-holds-${tenantSeq}`, name: `Calendar Holds Co ${tenantSeq}` },
      });
    }

    async function exampleScheduleDays(tenantId: string) {
      return withTenant({ tenantId }, () =>
        prisma.scheduleDay.findMany({
          where: { id: { startsWith: EXAMPLE_ID_PREFIX } },
          select: { id: true, projectId: true, date: true, holdStatus: true, label: true },
          orderBy: { id: "asc" },
        }),
      );
    }

    /** The full assertion battery, for one tenant already seeded at `now`. */
    async function assertHoldBattery(tenantId: string, now: Date) {
      const weekStart = exampleCalendarWeekStart(now);
      const weekEnd = new Date(weekStart);
      weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);

      const rows = await exampleScheduleDays(tenantId);
      assert.equal(rows.length, 7, "seven example schedule days");
      for (const row of rows) {
        assert.ok(isExampleRecordId(row.id), `${row.id} must classify as an example`);
      }

      const inCurrentWeek = rows.filter((row) => row.date >= weekStart && row.date < weekEnd);
      assert.ok(
        inCurrentWeek.length >= 1,
        `the current week [${weekStart.toISOString()}, ${weekEnd.toISOString()}) must not be empty`,
      );

      // The W+8 collision: one Harbor & Pine hold and one Ridgeline hold on
      // the identical date, first_hold and second_hold, from two projects.
      // Every seeded date sits at 12:00:00.000Z (see lib/example-calendar-
      // seed.ts's holdDate), so the comparison point does too.
      const w8 = new Date(weekStart);
      w8.setUTCDate(w8.getUTCDate() + 8);
      w8.setUTCHours(12, 0, 0, 0);
      const w8Rows = rows.filter((row) => row.date.getTime() === w8.getTime());
      assert.equal(w8Rows.length, 2, "two holds share the W+8 date");
      assert.equal(
        new Set(w8Rows.map((row) => row.projectId)).size,
        2,
        "the W+8 collision is between two different projects",
      );
      assert.deepEqual(
        w8Rows.map((row) => row.holdStatus).sort(),
        ["first_hold", "second_hold"],
        "the W+8 collision is a first hold against a second hold",
      );

      const statusesPresent = new Set(rows.map((row) => row.holdStatus));
      for (const status of ALL_HOLD_STATUSES) {
        assert.ok(statusesPresent.has(status), `holdStatus "${status}" must appear somewhere in the ladder`);
      }

      const projectIds = [...new Set(rows.map((row) => row.projectId))];
      assert.equal(projectIds.length, 2, "the holds span exactly two example projects");
      const projects = await withTenant({ tenantId }, () =>
        prisma.project.findMany({
          where: { id: { in: projectIds } },
          select: { id: true, isExample: true, name: true },
        }),
      );
      assert.equal(projects.length, 2);
      for (const project of projects) {
        assert.ok(isExampleRecordId(project.id), `${project.id} must classify as an example`);
        assert.equal(
          project.isExample,
          false,
          `${project.name} must NOT be isExample: true, or the guided tour would pick it`,
        );
      }
    }

    await t.test("a Sunday anchor, on a tenant with no Northstar walkthrough at all", async () => {
      const tenant = await makeTenant();
      const now = new Date("2026-09-20T15:00:00Z"); // a Sunday
      await seedExampleCalendarHoldsForTenant(tenant.id, now);
      await assertHoldBattery(tenant.id, now);
    });

    await t.test("a Monday anchor, on a tenant with no Northstar walkthrough at all", async () => {
      const tenant = await makeTenant();
      const now = new Date("2026-09-14T09:00:00Z"); // a Monday
      await seedExampleCalendarHoldsForTenant(tenant.id, now);
      await assertHoldBattery(tenant.id, now);
    });

    await t.test("re-running with a later `now` re-dates the holds instead of duplicating them", async () => {
      const tenant = await makeTenant();
      const first = new Date("2026-09-14T09:00:00Z");
      await seedExampleCalendarHoldsForTenant(tenant.id, first);
      const before = await exampleScheduleDays(tenant.id);
      assert.equal(before.length, 7);

      const later = new Date("2026-09-28T09:00:00Z"); // two weeks on, a different Monday
      await seedExampleCalendarHoldsForTenant(tenant.id, later);
      const after = await exampleScheduleDays(tenant.id);

      assert.equal(after.length, 7, "still exactly seven rows: a reseed repairs, it does not duplicate");
      assert.deepEqual(
        after.map((row) => row.id),
        before.map((row) => row.id),
        "the same seven deterministic ids, re-dated in place",
      );
      const anyDateMoved = after.some(
        (row, i) => row.date.getTime() !== before[i].date.getTime(),
      );
      assert.ok(anyDateMoved, "the reseed must actually move at least one date");
    });

    await t.test(
      "the full walkthrough fixture also seeds the Calendar holds, and the guided tour still finds Northstar",
      async () => {
        const tenant = await makeTenant();
        await withTenant({ tenantId: tenant.id, writable: true }, () =>
          prisma.membership.create({
            data: {
              tenantId: tenant.id,
              clerkUserId: `user-${tenant.id}`,
              email: `owner-${tenant.id}@example.invalid`,
              role: "OWNER",
              status: "ACTIVE",
            },
          }),
        );

        const northstarProjectId = await seedExampleProjectForTenant(tenant.id);

        // The full fixture also writes each job's own shoot days
        // (lib/example-jobs/), so the Calendar ladder is picked out by its
        // "cal-" keys rather than by project.
        const rows = await exampleScheduleDays(tenant.id);
        const calendarRows = rows.filter((row) => row.id.includes("-cal-"));
        assert.equal(
          calendarRows.length,
          7,
          "the calendar holds ride along with the full guided-example fixture",
        );

        // The exact lookup lib/onboarding.ts uses to find the guided tour.
        const tourProject = await withTenant({ tenantId: tenant.id }, () =>
          prisma.project.findFirst({
            where: { isExample: true, deletedAt: null },
            select: { id: true },
            orderBy: { createdAt: "asc" },
          }),
        );
        assert.equal(
          tourProject?.id,
          northstarProjectId,
          "isExample:true must still resolve to Northstar, not a Calendar-only project",
        );
      },
    );
  } finally {
    await db.stop();
  }
});
