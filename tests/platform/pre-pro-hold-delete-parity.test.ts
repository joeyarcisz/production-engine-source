import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("GLM's hold detail methods are tenant-scoped and admin-only", () => {
  const route = read("app/api/pre-pro/holds/[id]/route.ts");
  const helper = read("lib/pre-pro-hold-delete.ts");

  assert.match(route, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(route, /deletePreProHold\(id\)/);
  assert.match(route, /\{ error: "Not found" \}, \{ status: 404 \}/);
  assert.match(route, /Cannot delete a hold that converted to a booking/);
  assert.match(route, /status: 409/);
  assert.match(route, /return NextResponse\.json\(\{ ok: true \}\)/);
  assert.match(route, /export const DELETE = withTenantRoute\(DELETEInner\)/);
  assert.match(route, /export const PATCH = withTenantRoute\(PATCHInner\)/);
  assert.match(route, /hold\.status === "released"/);
  assert.match(route, /clerkUserId: parsed\.data\.ownerUserId/);
  assert.match(route, /where: \{ tenantId, clerkUserId:/);

  assert.match(helper, /prisma\.hold\.findFirst/);
  assert.match(helper, /convertedBookingId/);
  assert.match(helper, /prisma\.hold\.delete/);
});

test("the complete Hold workflow carries GLM's administrator and owner seams", () => {
  const collection = read("app/api/pre-pro/holds/route.ts");
  const confirm = read("app/api/pre-pro/holds/[id]/confirm/route.ts");
  const release = read("app/api/pre-pro/holds/[id]/release/route.ts");
  const bookingDetail = read("app/api/projects/[projectId]/bookings/[bookingId]/route.ts");
  const schema = read("prisma/schema.prisma");

  assert.match(collection, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(collection, /ownerUser: \{ select: \{ id: true, name: true \} \}/);
  assert.match(collection, /where: \{ tenantId, clerkUserId: ownerUserId, status: "ACTIVE" \}/);
  assert.match(confirm, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(confirm, /convertedBookingId: booking\.id/);
  assert.doesNotMatch(confirm, /sourceHoldId:/);
  assert.match(confirm, /hold\.startDate && hold\.endDate/);
  assert.match(release, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(release, /status:\{in:\["pending","confirmed"\]\}/);
  assert.match(schema, /ownerUser\s+AuthUser\?\s+@relation\("HoldOwner"/);
  assert.match(schema, /@@unique\(\[tenantId, convertedBookingId\]\)/);
  assert.match(bookingDetail, /prisma\.\$transaction/);
  assert.match(bookingDetail, /hold\.updateMany\(\{ where: \{ convertedBookingId: row\.id \}, data: \{ convertedBookingId: null \} \}/);
});

test("an unconverted hold deletes only in its tenant and a converted hold survives", async (t) => {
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
    const { deletePreProHold } = await import("../../lib/pre-pro-hold-delete");

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "hold-delete-a", name: "Hold Delete A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "hold-delete-b", name: "Hold Delete B" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Hold Delete Client" },
    });
    const projectA = await prismaUnsafe.project.create({
      data: {
        tenantId: tenantA.id,
        clientId: clientA.id,
        name: "Hold Delete Project",
      },
    });
    const createHold = (tenantId: string, projectId?: string) =>
      prismaUnsafe.hold.create({
        data: {
          tenantId,
          projectId,
          resourceType: "PERSON",
          resourceId: "hold-resource",
          startDate: new Date("2026-10-01T08:00:00.000Z"),
          endDate: new Date("2026-10-01T18:00:00.000Z"),
        },
      });

    const removable = await createHold(tenantA.id, projectA.id);
    const converted = await createHold(tenantA.id, projectA.id);
    const foreign = await createHold(tenantB.id);
    const undated = await prismaUnsafe.hold.create({
      data: {
        tenantId: tenantA.id,
        projectId: projectA.id,
        resourceType: "PERSON",
        resourceId: "undated-resource",
        startDate: null,
        endDate: null,
      },
    });
    const booking = await prismaUnsafe.booking.create({
      data: {
        tenantId: tenantA.id,
        projectId: projectA.id,
        sourceHoldId: converted.id,
        resourceType: "PERSON",
        resourceId: "hold-resource",
        startsAt: new Date("2026-10-01T08:00:00.000Z"),
        endsAt: new Date("2026-10-01T18:00:00.000Z"),
      },
    });
    await prismaUnsafe.hold.update({
      where: { id: converted.id },
      data: { convertedBookingId: booking.id },
    });
    const undatedBooking = await prismaUnsafe.booking.create({
      data: {
        tenantId: tenantA.id,
        projectId: projectA.id,
        resourceType: "PERSON",
        resourceId: "undated-resource",
        startsAt: null,
        endsAt: null,
      },
    });
    await prismaUnsafe.hold.update({
      where: { id: undated.id },
      data: { status: "confirmed", convertedBookingId: undatedBooking.id },
    });
    const canonicalConversion = await prismaUnsafe.booking.findUnique({
      where: { id: undatedBooking.id },
      include: { fromHold: { select: { id: true } } },
    });
    assert.equal(canonicalConversion?.fromHold?.id, undated.id);
    assert.equal(canonicalConversion?.startsAt, null);
    assert.equal(canonicalConversion?.endsAt, null);
    const asA = (id: string) =>
      withTenant({ tenantId: tenantA.id }, () => deletePreProHold(id));

    assert.deepEqual(await asA(removable.id), { outcome: "deleted" });
    assert.equal(
      await prismaUnsafe.hold.findUnique({ where: { id: removable.id } }),
      null,
    );
    assert.deepEqual(await asA(converted.id), { outcome: "converted" });
    assert.ok(
      await prismaUnsafe.hold.findUnique({ where: { id: converted.id } }),
      "a confirmed booking must preserve its source hold",
    );
    assert.deepEqual(await asA(foreign.id), { outcome: "not_found" });
    assert.ok(
      await prismaUnsafe.hold.findUnique({ where: { id: foreign.id } }),
      "a tenant cannot delete another workspace's hold",
    );
    assert.deepEqual(await asA("missing-hold"), { outcome: "not_found" });
  } finally {
    await db.stop();
  }
});
