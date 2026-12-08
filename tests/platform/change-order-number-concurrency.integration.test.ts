/**
 * The change-order number allocator under actual concurrency.
 *
 * This is the half of lib/change-orders.ts that cannot be proved by calling a
 * function. The advisory lock only means anything when two transactions are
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
 *
 * WHAT THIS FAILS AGAINST. The pre-fix allocator was
 * `allocateChangeOrderNumber(projectId)`: a findFirst on the GLOBAL prisma
 * client, `orderBy: { number: "desc" }`, and POST /api/change-orders called it
 * before a bare `prisma.changeOrder.create` with no transaction anywhere.
 *
 * CONFIRMED, not asserted. That allocator and that route body were
 * reconstructed and run against this test's race on a real Postgres 17.10
 * before this file was added. Result, stable across four runs: of 8 parallel
 * submissions, 3 committed (CO-001, CO-002, CO-003) and 5 were REJECTED with
 * P2002 on @@unique([tenantId, projectId, number]), the "Change order number
 * collision, please retry" 409 shown to a producer who did nothing wrong. The
 * collisions.length assertion below fails on that run with actual 5, expected
 * 0. With allocateChangeOrderNumberInTx the same 8 land CO-001..CO-008 with no
 * rejection at all.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { deleteTenant } from "../../scripts/delete-tenant";

const CONCURRENT_SUBMISSIONS = 8;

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

test("parallel change orders on one project get distinct, contiguous numbers", async (t) => {
  const url = concurrentDatabaseUrl();
  if (!url) {
    if (process.env.CI) {
      throw new Error(
        "the change-order-number concurrency proof could not reach a real Postgres. " +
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
  const { allocateChangeOrderNumberInTx } = await import("../../lib/change-orders");

  const slug = `conum-${Date.now().toString(36)}`;
  const tenant = await prismaUnsafe.tenant.create({
    data: { slug, name: "Change order numbering" },
  });

  try {
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Unassigned", isDefault: true },
    });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Raced project" },
    });
    // A second project in the SAME tenant. The lock key is per tenant AND per
    // project, matching @@unique([tenantId, projectId, number]); a neighbouring
    // project must get its own sequence from CO-001 rather than continuing this
    // one's or serializing against it.
    const neighbourProject = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Neighbour project" },
    });

    /** Exactly what POST /api/change-orders does: allocate inside the tx. */
    const submitOne = (projectId: string, title: string) =>
      withTenant({ tenantId: tenant.id }, () =>
        prisma.$transaction(async (tx) => {
          const number = await allocateChangeOrderNumberInTx(
            tx,
            tenant.id,
            projectId,
          );
          return tx.changeOrder.create({
            data: {
              tenantId: tenant.id,
              projectId,
              number,
              title,
            },
            select: { number: true },
          });
        }),
      );

    // The race. Every one of these opens its own transaction on its own
    // connection; without the lock they read the same "latest" and collide on
    // @@unique([tenantId, projectId, number]), which is the 409 a producer sees.
    // allSettled rather than all, so a P2002 is reported as the specific
    // failure it is instead of collapsing the whole test into one rejection.
    const settled = await Promise.allSettled(
      Array.from({ length: CONCURRENT_SUBMISSIONS }, (_, i) =>
        submitOne(project.id, `Added a second camera ${i}`),
      ),
    );

    const rejected = settled.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    const collisions = rejected.filter(
      (r) => (r.reason as { code?: string })?.code === "P2002",
    );
    assert.equal(
      collisions.length,
      0,
      `${collisions.length} of ${CONCURRENT_SUBMISSIONS} parallel submissions collided ` +
        "on @@unique([tenantId, projectId, number]): the allocator is handing the " +
        "same number to concurrent callers, which is the 'Change order number " +
        "collision, please retry' 409",
    );
    assert.equal(
      rejected.length,
      0,
      `parallel submissions failed: ${rejected
        .map((r) => String((r.reason as Error)?.message ?? r.reason))
        .join(" | ")}`,
    );

    const numbers = (
      settled as PromiseFulfilledResult<{ number: string }>[]
    ).map((r) => r.value.number);

    assert.equal(
      new Set(numbers).size,
      CONCURRENT_SUBMISSIONS,
      `${CONCURRENT_SUBMISSIONS} parallel submissions produced duplicate numbers: ${numbers.join(", ")}`,
    );

    for (const number of numbers) {
      assert.match(
        number,
        /^CO-\d{3,}$/,
        `"${number}" is not a padded number in the CO-001 format`,
      );
    }

    // Contiguous, no gaps. A skipped number is not a 500, but change-order
    // numbers are a sequence a producer quotes to a client and reconciles an
    // invoice against, and a missing CO-004 is a phone call.
    const sequence = numbers
      .map((n) => Number(n.slice("CO-".length)))
      .sort((a, b) => a - b);
    assert.deepEqual(
      sequence,
      Array.from({ length: CONCURRENT_SUBMISSIONS }, (_, i) => i + 1),
      `parallel submissions skipped or repeated a number: ${numbers.join(", ")}`,
    );

    // Padding: the first eight are three digits, not "CO-1".
    assert.ok(numbers.includes("CO-008"), numbers.join(", "));

    // Every row actually landed, so the numbers above are not just what the
    // allocator returned in memory.
    assert.equal(
      await prismaUnsafe.changeOrder.count({ where: { projectId: project.id } }),
      CONCURRENT_SUBMISSIONS,
    );

    // The neighbouring project, in the SAME tenant, starts its own sequence at
    // CO-001. Numbering is per project; the lock key must not leak one
    // project's count into another's.
    const neighbour = await submitOne(neighbourProject.id, "Neighbour change");
    assert.equal(neighbour.number, "CO-001");

    // And a second wave continues from where the first stopped, rather than
    // restarting or jumping.
    const second = await Promise.all(
      Array.from({ length: 3 }, (_, i) =>
        submitOne(project.id, `Second wave ${i}`),
      ),
    );
    assert.deepEqual(
      second.map((r) => Number(r.number.slice("CO-".length))).sort((a, b) => a - b),
      [9, 10, 11],
    );
    // 010 and 011 keep the three-digit pad; 11 must not render as "CO-11".
    assert.ok(
      second.every((r) => /^CO-\d{3}$/.test(r.number)),
      second.map((r) => r.number).join(", "),
    );
  } finally {
    await deleteTenant(tenant.id);
    await prismaUnsafe.$disconnect();
  }
});
