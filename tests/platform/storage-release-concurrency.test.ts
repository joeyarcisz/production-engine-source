import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

// Two deletes of one file at the same moment must give its storage back once.
// That rests on Postgres row locking inside releaseUploadStorage's transaction,
// which pglite (one session) cannot exercise, so this needs the real thing and
// fails rather than skips without it.
test("two simultaneous deletes of one upload give its storage back once", async () => {
  const url = process.env.TEST_CONCURRENCY_DATABASE_URL;
  assert.ok(url && !/connection_limit=1\b/.test(url), "release-once protection requires TEST_CONCURRENCY_DATABASE_URL with real multi-connection Postgres");
  process.env.POSTGRES_PRISMA_URL = url;
  process.env.POSTGRES_URL_NON_POOLING = url;
  delete process.env.PE_AI_COMP_BUDGETS;
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env: process.env, stdio: "pipe" });
  const { prismaUnsafe } = await import("../../lib/prisma");
  const { reserveUploadBytes } = await import("../../lib/billing/usage-caps");
  const { releaseUploadStorage } = await import("../../lib/billing/storage-release");
  const tenant = await prismaUnsafe.tenant.create({ data: { slug: `release-race-${randomUUID()}`, name: "Release race fixture", status: "FREE" } });
  try {
    const kibUsed = async () => (await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id: tenant.id } })).storageKibUsed;
    const gone = { blobExists: async () => false };
    for (let round = 0; round < 5; round += 1) {
      const pathname = `uploads/${randomUUID()}/race-${round}.mp4`;
      await reserveUploadBytes({ tenantId: tenant.id, declaredBytes: 10 * 1024 * 1024, routeGrantBytes: 500 * 1024 * 1024, pathname });
      await reserveUploadBytes({ tenantId: tenant.id, declaredBytes: 1024 * 1024, routeGrantBytes: 500 * 1024 * 1024 });
      const before = await kibUsed();
      const fileUrl = `https://abc.private.blob.vercel-storage.com/${pathname}`;
      const results = await Promise.all([
        releaseUploadStorage(tenant.id, fileUrl, gone),
        releaseUploadStorage(tenant.id, fileUrl, gone),
        releaseUploadStorage(tenant.id, fileUrl, gone),
      ]);
      assert.equal(results.filter((result) => result === "released").length, 1, `round ${round}: ${results.join(", ")}`);
      assert.equal(await kibUsed(), before - 10 * 1024, `round ${round}: released exactly once`);
    }
  } finally {
    const { deleteTenant } = await import("../../scripts/delete-tenant");
    await deleteTenant(tenant.id);
    await prismaUnsafe.$disconnect();
  }
});
