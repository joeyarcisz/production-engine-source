/**
 * A soft-deleted crew member must not keep a live detail page.
 *
 * DELETE /api/people/crew/[id] soft-deletes on purpose, a hard delete
 * cascades into Bookings, Holds and StartworkPackets. The roster
 * (app/app/crew/page.tsx) filters on `deletedAt: null`, but the detail page
 * looked the row up by bare id, so a deleted crew member still rendered a
 * fully editable form.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { startDatabase } from "./helpers/ephemeral-db";

test("the crew detail page scopes its lookup to live rows", async () => {
  const source = await readFile(
    new URL("../../app/app/crew/[id]/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    source,
    /crewMember\.findFirst\(\{\s*where:\s*\{\s*id,\s*deletedAt:\s*null\s*\}\s*\}\)/,
    "the detail lookup must exclude soft-deleted crew, like the roster does",
  );
  // Tenancy doctrine: a scoped bare-id lookup is findFirst, never findUnique.
  assert.ok(!/crewMember\.findUnique/.test(source));
});

// Documents the soft-delete semantics the source guard above depends on:
// the row survives the delete, so only the `deletedAt: null` filter keeps it
// off the detail page.
test("a soft-deleted crew member survives the delete but resolves to nothing", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe, prisma } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "crew-sd", name: "Crew SD" },
    });
    const live = await prismaUnsafe.crewMember.create({
      data: { tenantId: tenant.id, name: "Live Gaffer", role: "Gaffer" },
    });
    const deleted = await prismaUnsafe.crewMember.create({
      data: {
        tenantId: tenant.id,
        name: "Deleted Gaffer",
        role: "Gaffer",
        deletedAt: new Date(),
      },
    });

    await withTenant({ tenantId: tenant.id }, async () => {
      // The exact query the detail page runs.
      const detail = (id: string) =>
        prisma.crewMember.findFirst({ where: { id, deletedAt: null } });

      assert.ok(await detail(live.id), "a live crew member still resolves");
      assert.equal(
        await detail(deleted.id),
        null,
        "a soft-deleted crew member must 404, not render an editable form",
      );

      // The roster and the detail page agree on what exists.
      const roster = await prisma.crewMember.findMany({ where: { deletedAt: null } });
      assert.deepEqual(
        roster.map((c) => c.id),
        [live.id],
      );
    });
  } finally {
    await db.stop();
  }
});
