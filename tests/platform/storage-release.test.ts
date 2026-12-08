/**
 * Deleting an upload gives its storage back (lib/billing/storage-release.ts),
 * and only ever what this workspace reserved for that exact file, only once
 * the private store says the bytes are gone, and only once.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startDatabase } from "./helpers/ephemeral-db";

const MB = 1024 * 1024;

test("a stored upload URL maps back to the pathname its storage was reserved under", async () => {
  const { storedUploadPathname } = await import("../../lib/billing/storage-release");
  const id = randomUUID();
  assert.equal(storedUploadPathname(`/api/uploads/file/links/${id}/cut.mp4`), `links/${id}/cut.mp4`);
  assert.equal(
    storedUploadPathname(`https://production-engine.com/api/uploads/file/links/${id}/cut.mp4`),
    `links/${id}/cut.mp4`,
  );
  assert.equal(
    storedUploadPathname(`https://abc.private.blob.vercel-storage.com/uploads/${id}/cut.mp4`),
    `uploads/${id}/cut.mp4`,
  );
  // Anything that is not one of the two upload shapes names no reservation.
  assert.equal(storedUploadPathname("https://example.com/logo.png"), null);
  assert.equal(storedUploadPathname(`https://abc.blob.vercel-storage.com/links/${id}/cut.mp4`), null);
  assert.equal(storedUploadPathname("not a url"), null);
  assert.equal(storedUploadPathname(null), null);
});

test("release on delete against a real database", async () => {
  const db = await startDatabase();
  assert.ok(db, "the storage ledger needs a database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  delete process.env.PE_AI_COMP_BUDGETS;
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { reserveUploadBytes, reserveStoredBytes, UsageCapError } = await import("../../lib/billing/usage-caps");
    const { releaseUploadStorage, releaseStoredBytes } = await import("../../lib/billing/storage-release");

    const kibUsed = async (id: string) =>
      (await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id } })).storageKibUsed;
    const ledger = (tenantId: string, pathname: string) =>
      prismaUnsafe.storageReservation.findFirst({ where: { tenantId, pathname } });
    const gone = { blobExists: async () => false };
    const stillThere = { blobExists: async () => true };

    const a = await prismaUnsafe.tenant.create({ data: { slug: "release-a", name: "A", status: "FREE" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "release-b", name: "B", status: "FREE" } });
    const cut = `uploads/${randomUUID()}/cut.mp4`;
    const cutUrl = `https://abc.private.blob.vercel-storage.com/${cut}`;

    // Reserving under a pathname records it beside the counter.
    assert.equal(await reserveUploadBytes({ tenantId: a.id, declaredBytes: 100 * MB, routeGrantBytes: 500 * MB, pathname: cut }), 100 * MB);
    assert.equal(await kibUsed(a.id), 100 * 1024);
    assert.equal((await ledger(a.id, cut))?.kib, 100 * 1024);

    // A retried token request for the same pathname is not charged twice, and
    // cannot be signed for more than the first one reserved.
    assert.equal(await reserveUploadBytes({ tenantId: a.id, declaredBytes: 200 * MB, routeGrantBytes: 500 * MB, pathname: cut }), 100 * MB);
    assert.equal(await kibUsed(a.id), 100 * 1024, "a retry is not charged again");

    // A refused reservation leaves no ledger row behind.
    const tooBig = `uploads/${randomUUID()}/too-big.mov`;
    await assert.rejects(
      reserveUploadBytes({ tenantId: a.id, declaredBytes: 200 * MB, routeGrantBytes: 500 * MB, pathname: tooBig }),
      UsageCapError,
    );
    assert.equal(await ledger(a.id, tooBig), null, "the refused upload's row rolled back with it");
    assert.equal(await kibUsed(a.id), 100 * 1024);

    // Nothing comes back while the store still holds the bytes.
    assert.equal(await releaseUploadStorage(a.id, cutUrl, stillThere), "still-stored");
    assert.equal(await kibUsed(a.id), 100 * 1024);
    assert.ok(await ledger(a.id, cut), "the reservation stays until the file is gone");

    // Another workspace cannot release a file it did not reserve.
    assert.equal(await releaseUploadStorage(b.id, cutUrl, gone), "not-reserved");
    assert.equal(await kibUsed(a.id), 100 * 1024);

    // Once gone, the file gives back exactly what it reserved, once.
    assert.equal(await releaseUploadStorage(a.id, cutUrl, gone), "released");
    assert.equal(await kibUsed(a.id), 0);
    assert.equal(await ledger(a.id, cut), null);
    assert.equal(await releaseUploadStorage(a.id, cutUrl, gone), "not-reserved", "a second delete gives nothing");
    assert.equal(await kibUsed(a.id), 0);

    // A linked upload's same-origin link releases its reservation the same way.
    const still = `links/${randomUUID()}/still.png`;
    await reserveUploadBytes({ tenantId: a.id, declaredBytes: 3 * MB, routeGrantBytes: 10 * MB, pathname: still });
    assert.equal(await releaseUploadStorage(a.id, `/api/uploads/file/${still}`, gone), "released");
    assert.equal(await kibUsed(a.id), 0);

    // A file stored before the ledger existed gives nothing back.
    await reserveStoredBytes(a.id, 20 * MB);
    const legacy = `https://abc.private.blob.vercel-storage.com/uploads/${randomUUID()}/old.pdf`;
    assert.equal(await releaseUploadStorage(a.id, legacy, gone), "not-reserved");
    assert.equal(await kibUsed(a.id), 20 * 1024);

    // The counter stops at zero rather than going negative (a count carried
    // over from before the ledger can be lower than one reservation).
    const floor = `uploads/${randomUUID()}/floor.mp4`;
    await reserveUploadBytes({ tenantId: b.id, declaredBytes: 10 * MB, routeGrantBytes: 500 * MB, pathname: floor });
    await prismaUnsafe.tenant.update({ where: { id: b.id }, data: { storageKibUsed: 3 } });
    assert.equal(
      await releaseUploadStorage(b.id, `https://abc.private.blob.vercel-storage.com/${floor}`, gone),
      "released",
    );
    assert.equal(await kibUsed(b.id), 0);

    // A store that cannot say whether the file is gone releases nothing and never throws.
    const unsure = `uploads/${randomUUID()}/unsure.mp4`;
    await reserveUploadBytes({ tenantId: b.id, declaredBytes: 1 * MB, routeGrantBytes: 500 * MB, pathname: unsure });
    const failing = { blobExists: async () => { throw new Error("store unavailable"); } };
    assert.equal(
      await releaseUploadStorage(b.id, `https://abc.private.blob.vercel-storage.com/${unsure}`, failing),
      "failed",
    );
    assert.equal(await kibUsed(b.id), 1024);

    // A server write that the same request then removed gives its exact size back.
    await releaseStoredBytes(a.id, 20 * MB);
    assert.equal(await kibUsed(a.id), 0);
  } finally {
    await db.stop();
  }
});
