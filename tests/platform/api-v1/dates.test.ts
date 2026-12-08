/**
 * Dates (FR-006). A shoot day is stored at noon UTC and read in the
 * workspace's zone; project and deliverable dates are stored as UTC midnight
 * from a bare date and read back as that UTC date; timestamps are ISO 8601
 * UTC. Each check is built so the wrong reading gives a different answer.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { ALL_READ_SCOPES, bootApiV1, seedWorkspace } from "./harness";

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

test("date-only values are workspace days and timestamps are UTC", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken } = env;
  try {
    const a = await seedWorkspace(prisma, "dates-a", "America/Chicago");
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Partner", ALL_READ_SCOPES);

    // Noon UTC on the 15th is the 15th in Chicago.
    const day = await call("GET", `/api/v1/shoot-days/${a.shootDay.id}`, { token });
    assert.equal(day.status, 200);
    assert.equal(day.body.date, "2026-10-15");
    assert.equal(day.body.time_zone, "America/Chicago");
    assert.equal(day.body.call_time, "07:00");
    assert.equal(day.body.wrap_time, "19:00");
    assert.match(day.body.created_at, ISO_UTC);

    // An instant that is the 16th in UTC but the evening of the 15th in
    // Chicago reads as the 15th: the zone is applied, not the UTC date.
    const evening = await prisma.scheduleDay.create({
      data: { tenantId: a.tenant.id, projectId: a.project.id, date: new Date("2026-10-16T02:00:00.000Z"), startTime: "18:00" },
    });
    const late = await call("GET", `/api/v1/shoot-days/${evening.id}`, { token });
    assert.equal(late.body.date, "2026-10-15");
    const listed = await call("GET", `/api/v1/projects/${a.project.id}/shoot-days`, { token });
    assert.deepEqual(
      listed.body.data.map((row: { id: string; date: string }) => [row.id, row.date]),
      [
        [evening.id, "2026-10-15"],
        [a.shootDay.id, "2026-10-15"],
      ],
    );

    // Project dates are stored as UTC midnight from a bare date. Read in
    // Chicago they would be the day before; they must read back unchanged.
    const project = await call("GET", `/api/v1/projects/${a.project.id}`, { token });
    assert.equal(project.body.start_date, "2026-11-02");
    assert.equal(project.body.end_date, "2026-11-04");
    assert.match(project.body.created_at, ISO_UTC);
    assert.match(project.body.updated_at, ISO_UTC);

    const deliverable = await call("GET", `/api/v1/deliverables/${a.deliverable.id}`, { token });
    assert.equal(deliverable.body.due_date, "2026-12-01");

    // Null dates stay null.
    const bare = await prisma.project.create({ data: { tenantId: a.tenant.id, clientId: a.client.id, name: "No dates" } });
    const bareRead = await call("GET", `/api/v1/projects/${bare.id}`, { token });
    assert.equal(bareRead.body.start_date, null);
    assert.equal(bareRead.body.end_date, null);

    // /me names the zone every date-only value is in.
    assert.equal((await call("GET", "/api/v1/me", { token })).body.workspace.time_zone, "America/Chicago");
  } finally {
    await db.stop();
  }
});

test("the date helpers read a zone day and a UTC day", async () => {
  const { shootDayDate, utcDate, timestamp } = await import("../../../lib/api-v1/dates");
  assert.equal(shootDayDate(new Date("2026-10-15T12:00:00.000Z"), "America/Chicago"), "2026-10-15");
  assert.equal(shootDayDate(new Date("2026-10-16T02:00:00.000Z"), "America/Chicago"), "2026-10-15");
  assert.equal(shootDayDate(new Date("2026-10-16T02:00:00.000Z"), "UTC"), "2026-10-16");
  assert.equal(utcDate(new Date("2026-11-02T00:00:00.000Z")), "2026-11-02");
  assert.equal(utcDate(null), null);
  assert.equal(timestamp(new Date("2026-11-02T05:06:07.000Z")), "2026-11-02T05:06:07.000Z");
  assert.equal(timestamp(null), null);
});
