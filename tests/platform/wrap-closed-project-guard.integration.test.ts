/**
 * What `refuseIfProjectClosed` actually answers, against a real database.
 *
 * tests/platform/closeout-writes-respect-a-closed-project.test.ts proves every
 * closeout write calls the guard. That is a source check, and a source check
 * cannot tell whether the guard refuses anything: it had zero callers for
 * long enough that nothing had ever run it in anger.
 *
 * So this file runs it. Three answers, and each one is a different thing a
 * producer sees:
 *
 *   open project     -> null, the write proceeds
 *   closed project   -> 409 naming the action that undoes it
 *   missing project  -> 404
 *
 * The 404 case matters as much as the 409. Two closeout routes used to answer
 * 404 for a CLOSED project, which told a producer holding a finished job that
 * the job did not exist. Collapsing those two answers back together is the
 * regression this pins.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";
import { deleteTenant } from "../../scripts/delete-tenant";

/**
 * TEST_DATABASE_URL can be a database other tests have already used, so the
 * fixtures are removed at the end and any leftovers from a run that died
 * mid-test are removed at the start. A unique-constraint failure on `slug` is
 * not a finding about the guard.
 */
const SLUGS = ["wrap-guard-a", "wrap-guard-b"] as const;

test("the closed-project guard tells three different truths", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip(
      "no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)",
    );
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  const created: string[] = [];

  try {
    const { prisma } = await import("../../lib/prisma");
    const { Prisma } = await import("@prisma/client");

    /**
     * Projects are created through the Unchecked input on purpose. The tenant
     * extension stamps the scalar `tenantId` itself, so the checked variant --
     * which demands a nested `tenant: { connect }`, is the wrong shape here
     * and fails at runtime rather than at the type level.
     */
    const newProject = (
      data: import("@prisma/client").Prisma.ProjectUncheckedCreateInput,
    ) => prisma.project.create({ data, select: { id: true } });
    void Prisma;

    /**
     * Project.clientId is NOT NULL, so a project needs a client to exist at
     * all. Nothing here reads the client; it is scaffolding for the FK.
     */
    const newClient = (tenantId: string, name: string) =>
      prisma.client.create({
        data: {
          tenantId,
          name,
        } as import("@prisma/client").Prisma.ClientUncheckedCreateInput,
        select: { id: true },
      });
    const { refuseIfProjectClosed, isWrapReadOnly } =
      await import("../../lib/wrap-access");

    const stale = await prisma.tenant.findMany({
      where: { slug: { in: [...SLUGS] } },
      select: { id: true },
    });
    for (const row of stale) await deleteTenant(row.id);
    const tenant = await prisma.tenant.create({
      data: { slug: SLUGS[0], name: "Wrap Guard" },
    });
    created.push(tenant.id);
    const asTenant = <T>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);

    const client = await asTenant(() => newClient(tenant.id, "Acme"));
    const open = await asTenant(() =>
      newProject({
        tenantId: tenant.id,
        clientId: client.id,
        name: "Still shooting",
      }),
    );
    const closed = await asTenant(() =>
      newProject({
        tenantId: tenant.id,
        clientId: client.id,
        name: "Wrapped and archived",
        // How the close endpoint marks a finished job: the soft-delete stamp
        // is what takes it out of every active list, and closedAt is what the
        // banner prints.
        deletedAt: new Date(),
        closedAt: new Date(),
      }),
    );

    await t.test("an open project is not refused", async () => {
      const refusal = await asTenant(() =>
        refuseIfProjectClosed(open.id, "record a payroll closeout"),
      );
      assert.equal(refusal, null);
    });

    await t.test("a closed project is refused with the way out", async () => {
      const refusal = await asTenant(() =>
        refuseIfProjectClosed(closed.id, "record a payroll closeout"),
      );
      assert.ok(refusal, "a closed project must be refused");
      assert.equal(refusal.status, 409);

      const body = (await refusal.json()) as { error?: string };
      assert.match(body.error ?? "", /closed/i);
      // The refusal has to carry the action, because reopening the project is
      // the only thing the producer can do about it.
      assert.match(body.error ?? "", /Reopen it to record a payroll closeout/);
    });

    await t.test("a project that is not there is still a 404", async () => {
      const refusal = await asTenant(() =>
        refuseIfProjectClosed("does-not-exist", "record a payroll closeout"),
      );
      assert.ok(refusal);
      assert.equal(
        refusal.status,
        404,
        "a missing project and a closed one are different answers",
      );
    });

    await t.test(
      "another workspace's project reads as missing, not as open",
      async () => {
        // The guard runs inside the request's tenant scope, so a neighbouring
        // workspace's id must not resolve. If it did, the guard would answer
        // null and wave the write through.
        const other = await prisma.tenant.create({
          data: { slug: SLUGS[1], name: "Neighbour" },
        });
        created.push(other.id);
        const theirs = await withTenant({ tenantId: other.id }, async () => {
          const theirClient = await newClient(other.id, "Neighbour Co");
          return newProject({
            tenantId: other.id,
            clientId: theirClient.id,
            name: "Not yours",
          });
        });

        const refusal = await asTenant(() =>
          refuseIfProjectClosed(theirs.id, "record a payroll closeout"),
        );
        assert.ok(refusal, "a cross-tenant id must never proceed");
        assert.equal(refusal.status, 404);
      },
    );

    await t.test("the page-side and route-side reads agree", async () => {
      // isWrapReadOnly is what hides the buttons; refuseIfProjectClosed is
      // what stops the write. A project the pages call read-only that the
      // routes still accept is the exact gap this whole change closed.
      const rows = await asTenant(() =>
        prisma.project.findMany({
          where: { id: { in: [open.id, closed.id] } },
          select: { id: true, deletedAt: true },
        }),
      );
      assert.equal(rows.length, 2);
      for (const row of rows) {
        const refusal = await asTenant(() =>
          refuseIfProjectClosed(row.id, "record a payroll closeout"),
        );
        assert.equal(
          isWrapReadOnly(row),
          refusal !== null,
          `hidden-in-UI and refused-by-route disagree for ${row.id}`,
        );
      }
    });
  } finally {
    for (const id of created) {
      await deleteTenant(id).catch(() => undefined);
    }
    await db.stop();
  }
});
