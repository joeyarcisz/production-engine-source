/**
 * A workspace may attach, delete or reserve a file in the shared private store
 * only when its own upload reserved that file (lib/private-blob-ownership.ts).
 * Every workspace shares one store and pathnames carry no workspace id, so
 * without these checks a link copied out of one workspace could be attached in
 * another and then deleted or read back with the store's credentials.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startDatabase } from "./helpers/ephemeral-db";

const STORE = "https://abc.private.blob.vercel-storage.com";

test("only Vercel Blob hosts count as store hosts", async () => {
  const { isBlobStoreHost } = await import("../../lib/private-blob-ownership");
  assert.equal(isBlobStoreHost("abc.private.blob.vercel-storage.com"), true);
  assert.equal(isBlobStoreHost("xyz.public.blob.vercel-storage.com"), true);
  assert.equal(isBlobStoreHost("BLOB.VERCEL-STORAGE.COM"), true);
  assert.equal(isBlobStoreHost("drive.google.com"), false);
  assert.equal(isBlobStoreHost("blob.vercel-storage.com.example.com"), false);
});

test("ownership against a real database", async () => {
  const db = await startDatabase();
  assert.ok(db, "the ownership checks read the storage ledger");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { checkStoredUrl, deleteOwnedUpload, assertPathnameFree, UploadPathTakenError } = await import(
      "../../lib/private-blob-ownership"
    );

    const a = await prismaUnsafe.tenant.create({ data: { slug: "owner-a", name: "A", status: "FREE" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "owner-b", name: "B", status: "FREE" } });
    const reserve = async (tenantId: string, pathname: string) =>
      prismaUnsafe.storageReservation.create({ data: { tenantId, pathname, kib: 1 } });

    const cut = `uploads/${randomUUID()}/cut.mp4`;
    const cutUrl = `${STORE}/${cut}`;
    const logo = `links/${randomUUID()}/logo.png`;
    const logoLink = `/api/uploads/file/${logo}`;
    await reserve(a.id, cut);
    await reserve(a.id, logo);

    await test("saving a URL from a request", async () => {
      // Its own uploads, as a store URL or as a same-origin link, absolute or not.
      assert.equal(await checkStoredUrl(a.id, cutUrl), "owned");
      assert.equal(await checkStoredUrl(a.id, logoLink), "owned");
      assert.equal(await checkStoredUrl(a.id, `https://production-engine.com${logoLink}`), "owned");

      // Another workspace's uploads are refused in every form.
      assert.equal(await checkStoredUrl(b.id, cutUrl), "refused");
      assert.equal(await checkStoredUrl(b.id, logoLink), "refused");
      assert.equal(await checkStoredUrl(b.id, `https://production-engine.com${logoLink}`), "refused");

      // A stored file from before reservations existed has no owner to prove.
      assert.equal(await checkStoredUrl(a.id, `${STORE}/uploads/${randomUUID()}/old.pdf`), "refused");

      // Any other Blob store URL, and anything that is not an absolute http(s) link.
      assert.equal(await checkStoredUrl(a.id, `${STORE}/w9/${randomUUID()}.pdf`), "refused");
      assert.equal(await checkStoredUrl(a.id, "https://xyz.public.blob.vercel-storage.com/logo.png"), "refused");
      assert.equal(await checkStoredUrl(a.id, cut), "refused", "a bare pathname would be read from the shared store");
      assert.equal(await checkStoredUrl(a.id, "javascript:alert(1)"), "refused");
      assert.equal(await checkStoredUrl(a.id, "not a link"), "refused");

      // A link to somewhere else is the producer's to paste.
      assert.equal(await checkStoredUrl(b.id, "https://drive.google.com/file/d/abc/view"), "outside");
      assert.equal(await checkStoredUrl(b.id, "https://vimeo.com/123"), "outside");
    });

    await test("deleting a stored file", async () => {
      const deleted: string[] = [];
      const deleteBlob = async (pathname: string) => {
        deleted.push(pathname);
      };

      // Another workspace holding A's link on a row of its own deletes nothing.
      assert.equal(await deleteOwnedUpload(b.id, logoLink, { deleteBlob }), "kept");
      assert.equal(await deleteOwnedUpload(b.id, cutUrl, { deleteBlob }), "kept");
      assert.deepEqual(deleted, []);

      // Outside links, older files and empty values delete nothing either.
      assert.equal(await deleteOwnedUpload(a.id, "https://vimeo.com/123", { deleteBlob }), "kept");
      assert.equal(await deleteOwnedUpload(a.id, `${STORE}/uploads/${randomUUID()}/old.pdf`, { deleteBlob }), "kept");
      assert.equal(await deleteOwnedUpload(a.id, null, { deleteBlob }), "kept");
      assert.deepEqual(deleted, []);

      // Its own file is deleted by pathname, never by the URL on the row, so a
      // URL naming another host cannot point the delete anywhere else.
      assert.equal(await deleteOwnedUpload(a.id, `https://elsewhere.example/${cut}`, { deleteBlob }), "deleted");
      assert.equal(await deleteOwnedUpload(a.id, logoLink, { deleteBlob }), "deleted");
      assert.deepEqual(deleted, [cut, logo]);

      // A store that fails the delete throws, so the route keeps its row.
      await assert.rejects(
        deleteOwnedUpload(a.id, cutUrl, {
          deleteBlob: async () => {
            throw new Error("store unavailable");
          },
        }),
        /store unavailable/,
      );
    });

    await test("reserving a pathname for a new upload", async () => {
      const taken = { blobExists: async () => true };
      const free = { blobExists: async () => false };

      // A pathname the store already holds is refused to anyone who did not reserve it.
      await assert.rejects(assertPathnameFree(b.id, cut, taken), UploadPathTakenError);
      await assert.rejects(assertPathnameFree(null, cut, taken), UploadPathTakenError);

      // A retried token request for its own upload goes through.
      await assertPathnameFree(a.id, cut, taken);

      // A fresh pathname goes through.
      await assertPathnameFree(b.id, `uploads/${randomUUID()}/new.mp4`, free);

      // A store that cannot answer stops the upload.
      await assert.rejects(
        assertPathnameFree(b.id, `uploads/${randomUUID()}/new.mp4`, {
          blobExists: async () => {
            throw new Error("store unavailable");
          },
        }),
        /store unavailable/,
      );
      assert.equal(new UploadPathTakenError().httpStatus, 409);
    });

    await test("a comped workspace's upload is still its own to attach and delete", async () => {
      // Comped workspaces are never refused storage, but their uploads must still
      // write a ledger row, or their own files would fail the ownership check.
      const { reserveUploadBytes } = await import("../../lib/billing/usage-caps");
      process.env.PE_AI_COMP_BUDGETS = "comp-owner=5";
      try {
        const comped = await prismaUnsafe.tenant.create({ data: { slug: "comp-owner", name: "Comp", status: "ACTIVE" } });
        const pathname = `links/${randomUUID()}/reel.mp4`;
        await reserveUploadBytes({ tenantId: comped.id, declaredBytes: 4096, routeGrantBytes: 500 * 1024 * 1024, pathname });

        assert.equal(await checkStoredUrl(comped.id, `/api/uploads/file/${pathname}`), "owned");
        const deleted: string[] = [];
        const outcome = await deleteOwnedUpload(comped.id, `/api/uploads/file/${pathname}`, {
          deleteBlob: async (p: string) => {
            deleted.push(p);
          },
        });
        assert.equal(outcome, "deleted");
        assert.deepEqual(deleted, [pathname]);
      } finally {
        delete process.env.PE_AI_COMP_BUDGETS;
      }
    });
  } finally {
    await db.stop();
  }
});
