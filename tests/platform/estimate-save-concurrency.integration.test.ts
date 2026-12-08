/**
 * The whole-estimate save under two producers.
 *
 * PUT /api/estimates/[id] is a full-document write: the builder loads every
 * field and every line item into local state and sends the lot back, and the
 * bulk sync deletes any stored line item the payload does not name. So two
 * producers with the same estimate open do not merge. The second save
 * overwrites the first's metadata and deletes the rows they added, and neither
 * producer is told. The first one finds their work missing on the next load.
 *
 * This cannot be shown sequentially: back-to-back saves are exactly what the
 * builder does on purpose. What must be proved is that a save carrying a
 * version the row has moved past is REFUSED, and that two simultaneous saves
 * cannot both land.
 *
 * Real Postgres only. The suite's pglite default is a single session pinned to
 * `connection_limit=1`, so parallel transactions queue in the pool and never
 * overlap: an unguarded save would pass there. The route body itself is not
 * callable from a test (it needs Next's request context for `cookies()`), so
 * the race runs against lib/estimate-save.ts through the same transaction
 * shape the route uses, and the route's own wiring is pinned by the source
 * assertions at the end of this file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { deleteTenant } from "../../scripts/delete-tenant";

function concurrentDatabaseUrl(): string | null {
  const url =
    process.env.TEST_CONCURRENCY_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
  if (!url) return null;
  if (/connection_limit=1\b/.test(url)) return null;
  return url;
}

test("concurrent whole-estimate saves", async (t) => {
  const url = concurrentDatabaseUrl();
  if (!url) {
    if (process.env.CI) {
      throw new Error(
        "the estimate-save concurrency proof could not reach a real Postgres. " +
          "It is the only test that exercises the optimistic-concurrency guard on " +
          "the whole-estimate save. Set TEST_CONCURRENCY_DATABASE_URL. Do not skip it.",
      );
    }
    t.skip(
      "no multi-connection Postgres (set TEST_CONCURRENCY_DATABASE_URL); " +
        "pglite is single-session and would pass a save with no guard at all",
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

  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { recomputeEstimateTotalsAndSyncScenario } = await import("../../lib/estimate-utils");
  const { claimEstimateAtVersion, StaleEstimateError, decideEstimateVersion } =
    await import("../../lib/estimate-save");

  const slug = `save-race-${Date.now().toString(36)}`;
  const tenant = await prismaUnsafe.tenant.create({
    data: { slug, name: "Save race" },
  });
  const asTenant = <T,>(fn: () => T | Promise<T>) =>
    withTenant({ tenantId: tenant.id }, fn);

  try {
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Unassigned", isDefault: true },
    });

    let seq = 0;
    async function seedEstimate() {
      seq += 1;
      return prismaUnsafe.estimate.create({
        data: {
          tenantId: tenant.id,
          clientId: client.id,
          estimateNumber: `SR-${seq}`,
          title: "Original title",
          status: "DRAFT",
          totalCents: 100_000,
          lineItems: {
            create: [
              {
                tenantId: tenant.id,
                name: "Director",
                category: "CREW",
                rateType: "DAY",
                unitRateCents: 100_000,
                quantity: 1,
                days: 1,
                lineTotalCents: 100_000,
                sortOrder: 0,
              },
            ],
          },
        },
        include: { lineItems: true },
      });
    }

    /**
     * The route's PUT transaction, minus auth and HTTP: claim the row at the
     * loaded version, then bulk-sync line items (deleting anything the payload
     * does not name), then recompute totals. Rates are DOLLARS in, integer
     * cents at the write, exactly as the route does it.
     */
    function save(input: {
      id: string;
      version: string | null;
      title: string;
      lines: Array<{ id?: string; name: string; unitRate: number }>;
    }) {
      return asTenant(() =>
        prisma.$transaction(async (tx) => {
          await claimEstimateAtVersion(tx, {
            id: input.id,
            expectedVersion: input.version === null ? null : new Date(input.version),
            data: { title: input.title, status: "DRAFT" },
          });

          const existingItems = await tx.estimateLineItem.findMany({
            where: { estimateId: input.id },
            select: { id: true },
          });
          const existingIds = new Set(existingItems.map((i) => i.id));
          const incomingIds = new Set(
            input.lines.filter((l) => l.id && existingIds.has(l.id)).map((l) => l.id),
          );
          const toDelete = [...existingIds].filter((eid) => !incomingIds.has(eid));
          if (toDelete.length > 0) {
            await tx.estimateLineItem.deleteMany({ where: { id: { in: toDelete } } });
          }
          for (const [i, line] of input.lines.entries()) {
            const unitRateCents = Math.round(line.unitRate * 100);
            if (line.id && existingIds.has(line.id)) {
              await tx.estimateLineItem.update({
                where: { id: line.id },
                data: { name: line.name, unitRateCents, lineTotalCents: unitRateCents, sortOrder: i },
              });
            } else {
              await tx.estimateLineItem.create({
                data: {
                  tenantId: tenant.id,
                  estimateId: input.id,
                  name: line.name,
                  category: "CREW",
                  rateType: "DAY",
                  unitRateCents,
                  quantity: 1,
                  days: 1,
                  lineTotalCents: unitRateCents,
                  sortOrder: i,
                },
              });
            }
          }
          await recomputeEstimateTotalsAndSyncScenario(tx, input.id);
          return tx.estimate.findFirstOrThrow({ where: { id: input.id } });
        }),
      );
    }

    await t.test("a save carrying a superseded version is refused, not applied", async () => {
      const estimate = await seedEstimate();
      const loadedVersion = estimate.updatedAt.toISOString();
      const directorId = estimate.lineItems[0]!.id;

      // Producer one saves: renames the estimate and adds a gaffer.
      await save({
        id: estimate.id,
        version: loadedVersion,
        title: "Producer one's cut",
        lines: [
          { id: directorId, name: "Director", unitRate: 1_000 },
          { name: "Gaffer", unitRate: 750 },
        ],
      });

      // Producer two has been sitting on the SAME loaded version. Their payload
      // does not name the gaffer, because it did not exist when they loaded.
      await assert.rejects(
        () =>
          save({
            id: estimate.id,
            version: loadedVersion,
            title: "Producer two's cut",
            lines: [{ id: directorId, name: "Director", unitRate: 1_200 }],
          }),
        StaleEstimateError,
      );

      // Producer one's work survives intact. This is the assertion the whole
      // file exists for: without the guard the gaffer is gone.
      const after = await prismaUnsafe.estimate.findFirstOrThrow({
        where: { id: estimate.id },
        include: { lineItems: { orderBy: { sortOrder: "asc" } } },
      });
      assert.equal(after.title, "Producer one's cut");
      assert.deepEqual(
        after.lineItems.map((l) => l.name),
        ["Director", "Gaffer"],
        "the stale save deleted a line item the winning save had created",
      );
      // Money stays integer cents through the survivor.
      assert.equal(after.lineItems[0]!.unitRateCents, 100_000);
      assert.equal(after.lineItems[1]!.unitRateCents, 75_000);
      assert.equal(after.totalCents, 175_000);
    });

    await t.test("two simultaneous saves: exactly one lands, the loser is refused", async () => {
      const estimate = await seedEstimate();
      const loadedVersion = estimate.updatedAt.toISOString();
      const directorId = estimate.lineItems[0]!.id;

      // The race proper. Both transactions are open at once on their own
      // connections, both hold the same version, and both would otherwise
      // rewrite the full line-item set.
      const outcomes = await Promise.allSettled([
        save({
          id: estimate.id,
          version: loadedVersion,
          title: "Cut A",
          lines: [
            { id: directorId, name: "Director", unitRate: 1_000 },
            { name: "A-only line", unitRate: 100 },
          ],
        }),
        save({
          id: estimate.id,
          version: loadedVersion,
          title: "Cut B",
          lines: [
            { id: directorId, name: "Director", unitRate: 2_000 },
            { name: "B-only line", unitRate: 200 },
          ],
        }),
      ]);

      const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
      const rejected = outcomes.filter((o) => o.status === "rejected");
      assert.equal(
        fulfilled.length,
        1,
        `expected exactly one save to land, ${fulfilled.length} did`,
      );
      assert.equal(rejected.length, 1);
      assert.ok(
        (rejected[0] as PromiseRejectedResult).reason instanceof StaleEstimateError,
        `the losing save failed with ${
          (rejected[0] as PromiseRejectedResult).reason?.constructor?.name
        } instead of a named staleness refusal`,
      );

      // The stored estimate is one producer's whole document, never a blend.
      const after = await prismaUnsafe.estimate.findFirstOrThrow({
        where: { id: estimate.id },
        include: { lineItems: { orderBy: { sortOrder: "asc" } } },
      });
      const names = after.lineItems.map((l) => l.name);
      assert.ok(
        (after.title === "Cut A" &&
          names.includes("A-only line") &&
          !names.includes("B-only line")) ||
          (after.title === "Cut B" &&
            names.includes("B-only line") &&
            !names.includes("A-only line")),
        `the two saves interleaved: title ${after.title}, lines ${names.join(", ")}`,
      );
      assert.equal(after.lineItems.length, 2);
    });

    await t.test("eight simultaneous saves leave one coherent document", async () => {
      const estimate = await seedEstimate();
      const loadedVersion = estimate.updatedAt.toISOString();
      const directorId = estimate.lineItems[0]!.id;

      const outcomes = await Promise.allSettled(
        Array.from({ length: 8 }, (_, i) =>
          save({
            id: estimate.id,
            version: loadedVersion,
            title: `Cut ${i}`,
            lines: [
              { id: directorId, name: "Director", unitRate: 1_000 + i },
              { name: `line-${i}`, unitRate: 10 + i },
            ],
          }),
        ),
      );
      assert.equal(
        outcomes.filter((o) => o.status === "fulfilled").length,
        1,
        "more than one of eight saves against the same version landed",
      );
      for (const outcome of outcomes) {
        if (outcome.status === "rejected") {
          assert.ok(outcome.reason instanceof StaleEstimateError);
        }
      }
      const after = await prismaUnsafe.estimate.findFirstOrThrow({
        where: { id: estimate.id },
        include: { lineItems: { orderBy: { sortOrder: "asc" } } },
      });
      assert.equal(after.lineItems.length, 2);
      const winner = Number(after.title.replace("Cut ", ""));
      assert.deepEqual(after.lineItems.map((l) => l.name), ["Director", `line-${winner}`]);
    });

    await t.test("the version a save returns is usable for the next one", async () => {
      const estimate = await seedEstimate();
      const directorId = estimate.lineItems[0]!.id;

      const first = await save({
        id: estimate.id,
        version: estimate.updatedAt.toISOString(),
        title: "Pass one",
        lines: [{ id: directorId, name: "Director", unitRate: 1_000 }],
      });
      // The totals recompute writes the row again after the metadata update, so
      // the value handed back has to be the row's CURRENT updatedAt or a
      // producer's own consecutive saves would read as a conflict.
      await save({
        id: estimate.id,
        version: first.updatedAt.toISOString(),
        title: "Pass two",
        lines: [{ id: directorId, name: "Director", unitRate: 1_100 }],
      });
      const after = await prismaUnsafe.estimate.findFirstOrThrow({
        where: { id: estimate.id },
      });
      assert.equal(after.title, "Pass two");
      assert.equal(after.totalCents, 110_000);
    });

    await t.test("an unversioned save still writes, so status-only flips keep working", async () => {
      const estimate = await seedEstimate();
      const directorId = estimate.lineItems[0]!.id;
      await save({
        id: estimate.id,
        version: null,
        title: "Original title",
        lines: [{ id: directorId, name: "Director", unitRate: 1_000 }],
      });
      const after = await prismaUnsafe.estimate.findFirstOrThrow({
        where: { id: estimate.id },
      });
      assert.equal(after.status, "DRAFT");
    });
  } finally {
    await deleteTenant(tenant.id);
    await prismaUnsafe.$disconnect();
  }

  await t.test("the version rule: content needs one, a status flip does not", () => {
    assert.equal(decideEstimateVersion({ status: "SENT" }).kind, "ok");
    assert.equal(decideEstimateVersion({ title: "x" }).kind, "missing");
    assert.equal(decideEstimateVersion({ lineItems: [] }).kind, "missing");
    assert.equal(decideEstimateVersion({ title: "x", version: "nope" }).kind, "invalid");
    const ok = decideEstimateVersion({
      title: "x",
      version: "2026-07-31T10:00:00.000Z",
    });
    assert.equal(ok.kind, "ok");
    assert.ok(ok.kind === "ok" && ok.expectedVersion instanceof Date);
    // Sending the token is not itself an edit: { status, version } stays a
    // status-only change, or the accepted-estimate lock would reject it.
    const statusOnly = decideEstimateVersion({
      status: "SENT",
      version: "2026-07-31T10:00:00.000Z",
    });
    assert.ok(statusOnly.kind === "ok" && statusOnly.contentKeys.length === 0);
  });

  await t.test("the route wires the guard as the first write in its transaction", () => {
    const source = readFileSync("app/api/estimates/[id]/route.ts", "utf8");
    assert.match(source, /decideEstimateVersion\(body\)/);
    assert.match(source, /claimEstimateAtVersion\(tx, \{ id, expectedVersion, data \}\)/);
    assert.match(source, /STALE_ESTIMATE_CODE/);
    assert.match(source, /instanceof StaleEstimateError\) return staleResponse\(\)/);
    // The claim must precede the destructive bulk sync, or a loser would
    // delete the winner's rows before finding out it lost.
    assert.ok(
      source.indexOf("claimEstimateAtVersion") <
        source.indexOf("tx.estimateLineItem.deleteMany"),
      "the compare-and-set no longer runs before the line-item delete",
    );
  });

  await t.test("the builder sends the version it loaded on every write", () => {
    const source = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
    assert.match(source, /rememberVersion\(data\.updatedAt \?\? null\)/);
    assert.match(source, /version: baseVersion/);
    assert.match(source, /STALE_ESTIMATE/);
    // Every PUT from the builder carries a version.
    const puts = source.match(/method: "PUT"/g) ?? [];
    const versions = source.match(/version: (?:baseVersion|data\.updatedAt \?\? null)/g) ?? [];
    assert.equal(
      versions.length,
      puts.length,
      `${puts.length} PUTs but only ${versions.length} carry a version`,
    );
  });
});
