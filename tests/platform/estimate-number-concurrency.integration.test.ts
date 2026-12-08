/**
 * The estimate-number allocator under actual concurrency.
 *
 * This is the half of lib/estimate-number.ts that cannot be proved by calling
 * a function. The advisory lock only means anything when two transactions are
 * open on two connections at the same moment, and a test that awaits its
 * creates one after another passes just as happily against an allocator with
 * no lock at all. Sequential proof of a concurrency fix is the exact shape of
 * a test that looks like evidence and is not.
 *
 * So this file needs a REAL Postgres. The suite's default in-process database
 * (pglite, via helpers/ephemeral-db) is a single session pinned to
 * `connection_limit=1`: parallel transactions queue in the Prisma pool and
 * never overlap, which would make a broken allocator pass. It is therefore
 * refused here rather than used, and the test declares itself skipped with the
 * reason. CI supplies TEST_CONCURRENCY_DATABASE_URL from its postgres service.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { deleteTenant } from "../../scripts/delete-tenant";

const CONCURRENT_CREATES = 8;

/**
 * A real, multi-connection Postgres, or null.
 *
 * Deliberately NOT `startDatabase()`: this test must not silently run against
 * a single-session database. It also refuses a URL that pins the pool to one
 * connection, which would reintroduce the same false pass through the back
 * door.
 */
function concurrentDatabaseUrl(): string | null {
  const url =
    process.env.TEST_CONCURRENCY_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
  if (!url) return null;
  if (/connection_limit=1\b/.test(url)) return null;
  return url;
}

test("parallel estimate creates get distinct, correctly padded numbers", async (t) => {
  const url = concurrentDatabaseUrl();
  if (!url) {
    if (process.env.CI) {
      throw new Error(
        "the estimate-number concurrency proof could not reach a real Postgres. " +
          "It is the only test that exercises the advisory lock; the pure-function " +
          "tests cannot see a missing lock at all. Set TEST_CONCURRENCY_DATABASE_URL. " +
          "Do not skip it.",
      );
    }
    t.skip(
      "no multi-connection Postgres (set TEST_CONCURRENCY_DATABASE_URL); " +
        "pglite is single-session and would pass a broken allocator",
    );
    return;
  }

  process.env.POSTGRES_PRISMA_URL = url;
  process.env.POSTGRES_URL_NON_POOLING = url;
  // The schema has to exist before the client connects. Running the same
  // `migrate deploy` CI runs keeps this from drifting from production DDL.
  // Output is captured rather than discarded so an unreachable database reads
  // as "could not migrate, here is why" instead of an opaque non-zero exit.
  try {
    execFileSync("npx", ["prisma", "migrate", "deploy"], {
      stdio: "pipe",
      env: { ...process.env, POSTGRES_PRISMA_URL: url, POSTGRES_URL_NON_POOLING: url },
    });
  } catch (error) {
    const detail = error as { stderr?: Buffer; stdout?: Buffer };
    throw new Error(
      `could not migrate the concurrency database: ${
        detail.stderr?.toString() || detail.stdout?.toString() || String(error)
      }`,
    );
  }

  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { generateEstimateNumberInTx } = await import("../../lib/estimate-number");

  const slug = `estnum-${Date.now().toString(36)}`;
  const tenant = await prismaUnsafe.tenant.create({
    data: { slug, name: "Estimate numbering" },
  });
  const other = await prismaUnsafe.tenant.create({
    data: { slug: `${slug}-b`, name: "Neighbour" },
  });

  try {
    await prismaUnsafe.tenantConfig.create({
      data: { tenantId: tenant.id, companyName: "Numbering", homeMarket: "Dallas, TX", documentNumberPrefix: "NFP" },
    });
    // Same prefix on purpose: the lock key is per tenant AND per prefix, and a
    // neighbour on the default prefix must not be able to consume this
    // tenant's numbers or serialize against them.
    await prismaUnsafe.tenantConfig.create({
      data: { tenantId: other.id, companyName: "Neighbour", homeMarket: "Dallas, TX", documentNumberPrefix: "NFP" },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Unassigned", isDefault: true },
    });
    const otherClient = await prismaUnsafe.client.create({
      data: { tenantId: other.id, name: "Unassigned", isDefault: true },
    });

    const createOne = (tenantId: string, clientId: string, index: number) =>
      withTenant({ tenantId }, () =>
        prisma.$transaction(async (tx) => {
          const estimateNumber = await generateEstimateNumberInTx(tx, tenantId);
          return tx.estimate.create({
            data: {
              tenantId,
              clientId,
              estimateNumber,
              title: `Parallel ${index}`,
              status: "DRAFT",
            },
            select: { estimateNumber: true },
          });
        }),
      );

    // The race. Every one of these opens its own transaction on its own
    // connection; without the lock they read the same "latest" and collide on
    // @@unique([tenantId, estimateNumber]), which is the 500 a producer sees.
    const results = await Promise.all(
      Array.from({ length: CONCURRENT_CREATES }, (_, i) =>
        createOne(tenant.id, client.id, i),
      ),
    );

    const numbers = results.map((r) => r.estimateNumber);
    const year = new Date().getFullYear();

    assert.equal(
      new Set(numbers).size,
      CONCURRENT_CREATES,
      `${CONCURRENT_CREATES} parallel creates produced duplicate numbers: ${numbers.join(", ")}`,
    );

    for (const number of numbers) {
      assert.match(
        number ?? "",
        new RegExp(`^NFP-${year}-\\d{3,}$`),
        `"${number}" is not a padded number in this tenant's namespace`,
      );
    }

    // No gaps either. A skipped number is not a 500, but a producer's estimate
    // numbers are a sequence they hand to clients and reconcile against.
    const sequence = numbers
      .map((n) => Number((n ?? "").slice(`NFP-${year}-`.length)))
      .sort((a, b) => a - b);
    assert.deepEqual(
      sequence,
      Array.from({ length: CONCURRENT_CREATES }, (_, i) => i + 1),
      "parallel creates skipped or repeated a number",
    );
    assert.equal(numbers.filter((n) => n === `NFP-${year}-001`).length, 1);

    // Padding: the first eight are three digits, not "NFP-2026-1".
    assert.ok(numbers.includes(`NFP-${year}-008`), numbers.join(", "));

    // The neighbouring tenant, on the SAME prefix, gets its own sequence from
    // 001. Numbering is per tenant; the shared lock key must not leak one
    // tenant's count into another's.
    const neighbour = await createOne(other.id, otherClient.id, 0);
    assert.equal(neighbour.estimateNumber, `NFP-${year}-001`);

    // And a second wave continues from where the first stopped, rather than
    // restarting or jumping.
    const second = await Promise.all(
      Array.from({ length: 3 }, (_, i) =>
        createOne(tenant.id, client.id, 100 + i),
      ),
    );
    assert.deepEqual(
      second
        .map((r) => Number((r.estimateNumber ?? "").slice(`NFP-${year}-`.length)))
        .sort((a, b) => a - b),
      [9, 10, 11],
    );
    // 010 and 011 keep the three-digit pad; 11 must not render as "NFP-2026-11".
    assert.ok(
      second.every((r) => /^NFP-\d{4}-\d{3}$/.test(r.estimateNumber ?? "")),
      second.map((r) => r.estimateNumber).join(", "),
    );
  } finally {
    await deleteTenant(tenant.id);
    await deleteTenant(other.id);
    await prismaUnsafe.$disconnect();
  }
});
