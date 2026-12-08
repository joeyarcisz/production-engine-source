/**
 * Deleting a project is a soft delete. It does not touch the Bookings and
 * Holds underneath it, and every reader that answers "is this person already
 * committed?" was reading those rows back.
 *
 * So a producer deletes a job, and for the rest of that job's dates the crew
 * on it stay booked. The booking form warns about a clash on a project that is
 * gone from every list in the app: they cannot open it, cannot cancel the
 * booking, cannot clear the warning. The sourcing picker greys the same people
 * out, and the person's own page shows them double-booked against it.
 *
 * A hold with no project at all is somebody's own time, not a job, so it has
 * to survive the same filter.
 *
 * The behaviour is proved against a real database, because the whole defect
 * lives in a `where` clause and a source grep cannot tell a correct filter
 * from one Prisma silently drops.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (relative: string) => {
  try {
    return readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");
  } catch {
    return "";
  }
};

const CONFLICTS_ROUTE = "app/api/production/people/[id]/conflicts/route.ts";
const SOURCING = "lib/crew-sourcing.ts";
const ENGAGEMENT = "app/app/people/[id]/sections/EngagementDetailSection.tsx";

// ── The filter, where the other three readers use it ──────────────────────

test("every conflict reader composes the shared filter, and does it with AND", () => {
  for (const file of [CONFLICTS_ROUTE, SOURCING, ENGAGEMENT]) {
    const source = read(file);
    assert.ok(source, `${file} is missing`);
    assert.match(
      source,
      /from "@\/lib\/people\/crew-conflicts"/,
      `${file} must use the shared filter, not its own copy of the rule`,
    );
  }

  // The trap this file exists to prevent a second time. Both the hold filter
  // and the resource-matching clauses beside it carry an `OR`; spreading them
  // into one object drops whichever came first, and the read still compiles
  // and still returns rows, so nothing fails until a producer reads a wrong
  // answer.
  for (const file of [CONFLICTS_ROUTE, SOURCING, ENGAGEMENT, "lib/people/crew-conflicts.ts"]) {
    const source = read(file);
    for (const name of ["LIVE_PROJECT_BOOKING", "LIVE_PROJECT_HOLD"]) {
      assert.doesNotMatch(
        source,
        new RegExp(`\\.\\.\\.${name}\\b`),
        `${file} spreads ${name}; it must be composed with AND: [${name}]`,
      );
    }
  }
});

test("the hold filter keeps holds that belong to no project", async () => {
  const { LIVE_PROJECT_HOLD } = await import("../../lib/people/crew-conflicts");
  // Someone's own unavailability is not a job, so `deletedAt` says nothing
  // about it. Narrowing this to `project: { deletedAt: null }` would drop
  // every personal hold and read as availability the person never gave.
  assert.deepEqual(LIVE_PROJECT_HOLD, {
    OR: [{ projectId: null }, { project: { deletedAt: null } }],
  });
});

// ── The behaviour, against a real database ────────────────────────────────

test("a deleted project's bookings and holds stop being conflicts", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { findCrewMemberConflicts } = await import("../../lib/people/crew-conflicts");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "conflict-scope", name: "Conflict Scope" },
    });
    const user = await prismaUnsafe.authUser.create({
      data: { email: "producer@conflict.test", passwordHash: "scrypt$x$y" },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Conflict Client" },
    });

    const live = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, name: "Still On", status: "ACTIVE", clientId: client.id },
    });
    const binned = await prismaUnsafe.project.create({
      data: {
        tenantId: tenant.id,
        name: "Cancelled Job",
        status: "ACTIVE",
        clientId: client.id,
        deletedAt: new Date("2026-08-01T00:00:00.000Z"),
      },
    });

    const crew = await prismaUnsafe.crewMember.create({
      data: { tenantId: tenant.id, name: "Gaffer", role: "Gaffer" },
    });

    // The same week, four ways of being committed.
    const startsAt = new Date("2026-09-14T00:00:00.000Z");
    const endsAt = new Date("2026-09-16T23:59:59.999Z");
    const window = { startsAt, endsAt };

    await prismaUnsafe.booking.create({
      data: {
        tenantId: tenant.id,
        projectId: live.id,
        resourceType: "PERSON",
        resourceId: crew.id,
        crewMemberId: crew.id,
        startsAt,
        endsAt,
        status: "CONFIRMED",
      },
    });
    await prismaUnsafe.booking.create({
      data: {
        tenantId: tenant.id,
        projectId: binned.id,
        resourceType: "PERSON",
        resourceId: crew.id,
        crewMemberId: crew.id,
        startsAt,
        endsAt,
        status: "CONFIRMED",
      },
    });
    await prismaUnsafe.hold.create({
      data: {
        tenantId: tenant.id,
        projectId: binned.id,
        resourceType: "PERSON",
        resourceId: crew.id,
        startDate: startsAt,
        endDate: endsAt,
        status: "confirmed",
      },
    });
    const personalHold = await prismaUnsafe.hold.create({
      data: {
        tenantId: tenant.id,
        projectId: null,
        resourceType: "PERSON",
        resourceId: crew.id,
        startDate: startsAt,
        endDate: endsAt,
        status: "pending",
      },
    });

    const conflicts = await withTenant(
      { tenantId: tenant.id, userId: user.id, role: "OWNER", writable: true },
      () => findCrewMemberConflicts(crew.id, window),
    );

    assert.deepEqual(
      conflicts
        .map((row) => `${row.source}:${row.projectTitle}`)
        .sort(),
      ["booking:Still On", "hold:Unassigned"],
      "only the live job and the personal hold are commitments",
    );

    // Named explicitly, so a future filter that keeps the deleted project by
    // dropping the personal hold cannot pass by counting to two.
    assert.equal(
      conflicts.filter((row) => row.id === personalHold.id).length,
      1,
      "a hold with no project is somebody's own time and must survive",
    );
    assert.equal(
      conflicts.some((row) => row.projectTitle === "Cancelled Job"),
      false,
      "nothing on the deleted project may be reported as a clash",
    );

    // Restoring the project brings its commitments back, which is what makes
    // the soft delete safe to use.
    await prismaUnsafe.project.update({
      where: { id: binned.id },
      data: { deletedAt: null },
    });
    const afterRestore = await withTenant(
      { tenantId: tenant.id, userId: user.id, role: "OWNER", writable: true },
      () => findCrewMemberConflicts(crew.id, window),
    );
    assert.equal(afterRestore.length, 4, "an undeleted project is a job again");
  } finally {
    await db.stop();
  }
});
