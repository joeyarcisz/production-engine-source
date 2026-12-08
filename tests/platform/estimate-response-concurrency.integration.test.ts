/**
 * The client decision under actual concurrency.
 *
 * A producer and a client can both be looking at the same public options link.
 * A double-click on "Approve" sends the same request twice. Two sibling
 * options can be approved from two browsers within the same second. Every one
 * of those is a normal Tuesday on a real job, and each of them lands two
 * transactions inside respondToEstimateOption() at the same moment.
 *
 * None of that can be proved by calling the function twice in a row. Sequential
 * calls take the second read AFTER the first has committed, so a decision path
 * with no serialization at all passes just as happily. This file therefore
 * needs a REAL Postgres.
 *
 * The suite's default in-process database (pglite, via helpers/ephemeral-db) is
 * a single session pinned to `connection_limit=1`: parallel transactions queue
 * in the Prisma pool and never overlap. It is refused here rather than used,
 * for the same reason estimate-number-concurrency refuses it. CI supplies
 * TEST_CONCURRENCY_DATABASE_URL from its postgres service.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { deleteTenant } from "../../scripts/delete-tenant";

/**
 * A real, multi-connection Postgres, or null. Deliberately NOT startDatabase():
 * a URL that pins the pool to one connection would reintroduce the false pass
 * through the back door, so it is rejected too.
 */
function concurrentDatabaseUrl(): string | null {
  const url =
    process.env.TEST_CONCURRENCY_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
  if (!url) return null;
  if (/connection_limit=1\b/.test(url)) return null;
  return url;
}

test("concurrent client decisions on one option set", async (t) => {
  const url = concurrentDatabaseUrl();
  if (!url) {
    if (process.env.CI) {
      throw new Error(
        "the client-decision concurrency proof could not reach a real Postgres. " +
          "It is the only test that exercises the Brief row lock; the sequential " +
          "tests in client-options-transaction cannot see a missing lock at all. " +
          "Set TEST_CONCURRENCY_DATABASE_URL. Do not skip it.",
      );
    }
    t.skip(
      "no multi-connection Postgres (set TEST_CONCURRENCY_DATABASE_URL); " +
        "pglite is single-session and would pass an unserialized decision path",
    );
    return;
  }

  process.env.POSTGRES_PRISMA_URL = url;
  process.env.POSTGRES_URL_NON_POOLING = url;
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

  const { prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { prepareClientOptionsLink } = await import("../../lib/client-options");
  const { respondToEstimateOption, EstimateResponseError, EstimateResponseConflictError } =
    await import("../../lib/estimate-response");

  const slug = `decide-${Date.now().toString(36)}`;
  const tenant = await prismaUnsafe.tenant.create({
    data: { slug, name: "Concurrent decisions" },
  });

  const asTenant = <T,>(fn: () => T | Promise<T>) =>
    withTenant({ tenantId: tenant.id }, fn);

  try {
    await prismaUnsafe.tenantConfig.create({
      data: {
        tenantId: tenant.id,
        companyName: "Concurrent decisions",
        homeMarket: "Dallas, TX",
        documentNumberPrefix: "CD",
      },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Unassigned", isDefault: true },
    });

    let seq = 0;
    async function seedOptionSet(label: string) {
      const brief = await prismaUnsafe.brief.create({
        data: {
          tenantId: tenant.id,
          clientId: client.id,
          title: `${label} campaign`,
          rawText: "A two-day production with three reviewed pricing paths.",
          source: "CHAT",
        },
      });
      for (const [index, key] of (["A", "B", "C"] as const).entries()) {
        seq += 1;
        const totalCents = 200_000 + index * 100_000;
        const estimate = await prismaUnsafe.estimate.create({
          data: {
            tenantId: tenant.id,
            briefId: brief.id,
            clientId: client.id,
            estimateNumber: `CD-${label}-${key}-${seq}`,
            title: `${label} campaign: Scenario ${key}`,
            status: "SENT",
            totalCents,
            lineItems: {
              create: [
                {
                  tenantId: tenant.id,
                  name: "Production crew",
                  category: "CREW",
                  department: "Production",
                  rateType: "DAY",
                  unitRateCents: totalCents,
                  quantity: 1,
                  days: 1,
                  lineTotalCents: totalCents,
                  sortOrder: 0,
                },
              ],
            },
            snapshots: {
              create: {
                tenantId: tenant.id,
                version: 1,
                reason: "GENERATED",
                payload: { scenario: key },
              },
            },
          },
          select: { id: true },
        });
        await prismaUnsafe.bidScenario.create({
          data: {
            tenantId: tenant.id,
            briefId: brief.id,
            label: key,
            title: key,
            description: `${key} reviewed option`,
            estimateId: estimate.id,
            totalCents,
          },
        });
      }
      await asTenant(() => prepareClientOptionsLink(brief.id));
      const tokens = await prismaUnsafe.estimate.findMany({
        where: { briefId: brief.id },
        orderBy: { estimateNumber: "asc" },
        select: { id: true, viewToken: true, title: true },
      });
      const byKey = (key: "A" | "B" | "C") => {
        const row = tokens.find((t) => t.title.endsWith(`Scenario ${key}`));
        assert.ok(row?.viewToken, `no view token seeded for scenario ${key}`);
        return { id: row.id, token: row.viewToken };
      };
      return { brief, A: byKey("A"), B: byKey("B"), C: byKey("C") };
    }

    // Every snapshot version this decision path writes has to be unique per
    // estimate. A racing pair that both compute currentVersion + 1 collide on
    // @@unique([tenantId, estimateId, version]) and the loser surfaces as a
    // raw 500 rather than an answer.
    async function assertNoDuplicateSnapshotVersions(estimateId: string) {
      const snapshots = await prismaUnsafe.estimateSnapshot.findMany({
        where: { estimateId },
        select: { version: true },
      });
      const versions = snapshots.map((s) => s.version);
      assert.equal(
        new Set(versions).size,
        versions.length,
        `duplicate snapshot versions on ${estimateId}: ${versions.join(", ")}`,
      );
    }

    await t.test("a double-clicked approval answers twice and books one project", async () => {
      const set = await seedOptionSet("double");

      // The race. Two transactions, two connections, one estimate. Without a
      // serialization point both pass the OPEN_STATUSES check, both compute
      // currentVersion + 1, and the loser 500s on the snapshot unique.
      const outcomes = await Promise.allSettled([
        asTenant(() => respondToEstimateOption({ token: set.B.token, action: "approve" })),
        asTenant(() => respondToEstimateOption({ token: set.B.token, action: "approve" })),
      ]);

      for (const [index, outcome] of outcomes.entries()) {
        assert.equal(
          outcome.status,
          "fulfilled",
          `approval ${index} did not get an answer: ${
            outcome.status === "rejected" ? String(outcome.reason?.stack ?? outcome.reason) : ""
          }`,
        );
      }
      const [one, two] = outcomes.map((o) =>
        o.status === "fulfilled" ? o.value : null,
      );
      assert.ok(one && two);
      assert.equal(one.status, "ACCEPTED");
      assert.equal(two.status, "ACCEPTED");
      assert.equal(one.estimateId, set.B.id);
      assert.equal(two.estimateId, set.B.id);
      // Same answer, not two different ones. A client clicking twice must not
      // be told about two different projects.
      assert.ok(one.projectId);
      assert.equal(one.projectId, two.projectId);
      // Exactly one of them created it; the other is the idempotent replay.
      assert.equal(
        [one, two].filter((r) => r.projectCreated).length,
        1,
        "a double-clicked approval created the project twice or not at all",
      );
      assert.equal(
        [one, two].filter((r) => r.idempotent).length,
        1,
        "neither reply, or both replies, claimed to be the replay",
      );

      assert.equal(
        await prismaUnsafe.project.count({ where: { briefId: set.brief.id } }),
        1,
      );
      assert.equal(
        await prismaUnsafe.projectBudget.count({
          where: { projectId: one.projectId! },
        }),
        1,
      );
      assert.equal(
        await prismaUnsafe.estimate.count({
          where: { briefId: set.brief.id, status: "ACCEPTED" },
        }),
        1,
      );
      await assertNoDuplicateSnapshotVersions(set.B.id);
    });

    await t.test("two sibling options approved at once leave one winner and a truthful conflict", async () => {
      const set = await seedOptionSet("siblings");

      const outcomes = await Promise.allSettled([
        asTenant(() => respondToEstimateOption({ token: set.A.token, action: "approve" })),
        asTenant(() => respondToEstimateOption({ token: set.C.token, action: "approve" })),
      ]);

      const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
      const rejected = outcomes.filter((o) => o.status === "rejected");
      assert.equal(fulfilled.length, 1, "both sibling options were approved");
      assert.equal(rejected.length, 1);

      // The loser gets a named domain conflict that names the winner, NOT a
      // Prisma unique-constraint error that the route turns into a 500.
      const reason = (rejected[0] as PromiseRejectedResult).reason;
      assert.ok(
        reason instanceof EstimateResponseConflictError,
        `the losing sibling got ${reason?.constructor?.name}: ${String(reason?.message)}`,
      );
      assert.equal(reason.code, "CONFLICT");
      assert.ok(
        reason.winningEstimateId === set.A.id || reason.winningEstimateId === set.C.id,
        "the conflict did not name the winning option",
      );
      assert.ok(reason.projectId, "the conflict did not name the booked project");

      assert.equal(
        await prismaUnsafe.project.count({ where: { briefId: set.brief.id } }),
        1,
      );
      assert.equal(
        await prismaUnsafe.estimate.count({
          where: { briefId: set.brief.id, status: "ACCEPTED" },
        }),
        1,
      );
      await assertNoDuplicateSnapshotVersions(set.A.id);
      await assertNoDuplicateSnapshotVersions(set.C.id);
    });

    await t.test("approve racing revise on one option ends in exactly one state", async () => {
      const set = await seedOptionSet("mixed");

      const outcomes = await Promise.allSettled([
        asTenant(() => respondToEstimateOption({ token: set.B.token, action: "approve" })),
        asTenant(() =>
          respondToEstimateOption({
            token: set.B.token,
            action: "revise",
            message: "Move one shoot day into prelight.",
          }),
        ),
      ]);

      // Whichever order they serialize in, neither may be a Prisma error. The
      // loser is either a domain refusal or a recorded second response.
      for (const outcome of outcomes) {
        if (outcome.status === "rejected") {
          assert.ok(
            outcome.reason instanceof EstimateResponseError,
            `a racing response leaked ${outcome.reason?.constructor?.name}: ${String(
              outcome.reason?.message,
            )}`,
          );
        }
      }
      const estimate = await prismaUnsafe.estimate.findFirstOrThrow({
        where: { id: set.B.id },
      });
      assert.ok(
        estimate.status === "ACCEPTED" || estimate.status === "REVISION_REQUESTED",
        `the raced option settled on ${estimate.status}`,
      );
      // Approve-then-revise must not leave an accepted estimate without its
      // project, or a project for an estimate that was sent back.
      assert.equal(
        await prismaUnsafe.project.count({ where: { briefId: set.brief.id } }),
        estimate.status === "ACCEPTED" ? 1 : 0,
      );
      await assertNoDuplicateSnapshotVersions(set.B.id);
    });

    await t.test("eight simultaneous approvals of one option all get the same answer", async () => {
      const set = await seedOptionSet("storm");

      const outcomes = await Promise.allSettled(
        Array.from({ length: 8 }, () =>
          asTenant(() => respondToEstimateOption({ token: set.B.token, action: "approve" })),
        ),
      );

      const failures = outcomes.filter((o) => o.status === "rejected");
      assert.equal(
        failures.length,
        0,
        `${failures.length} of 8 identical approvals failed: ${failures
          .map((f) => String((f as PromiseRejectedResult).reason?.message))
          .join(" | ")}`,
      );
      const projectIds = new Set(
        outcomes.map((o) => (o as PromiseFulfilledResult<{ projectId: string | null }>).value.projectId),
      );
      assert.equal(projectIds.size, 1, "identical approvals reported different projects");
      assert.equal(
        await prismaUnsafe.project.count({ where: { briefId: set.brief.id } }),
        1,
      );
      await assertNoDuplicateSnapshotVersions(set.B.id);
    });
  } finally {
    await deleteTenant(tenant.id);
    await prismaUnsafe.$disconnect();
  }
});
