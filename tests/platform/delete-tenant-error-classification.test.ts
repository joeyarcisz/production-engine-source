/**
 * deleteTenant() tells a Restrict block apart from a real failure.
 *
 * WHAT WAS WRONG. Clearing a workspace runs every model's delete under one
 * `catch {}`. That catch is load-bearing: a delete blocked by an onDelete:
 * Restrict edge is SUPPOSED to throw, be left alone, and succeed on a later
 * pass once its children are gone. But it caught everything, so a dropped
 * connection, a missing permission or a model that no longer matched the
 * schema was absorbed once per remaining model and then reported by the Tenant
 * delete at the end as whatever the last statement happened to hit.
 *
 * It cost a real investigation. tests/platform/financial-money-integrity.test.ts
 * died in its cleanup with "Server has closed the connection", which is also
 * the symptom of a stale Prisma client, so nobody could tell an expected local
 * failure from a broken checkout. The actual first error was a legitimate
 * Restrict block on Project, 229 models before the one that got reported.
 *
 * WHAT IS PINNED HERE. The classifier, because it is the whole decision and
 * because one of its two shapes cannot be reached from CI. The pass loop must
 * absorb a block and must NOT absorb anything else silently.
 *
 * These are pure: no database, no fixture. The delete itself is guarded by
 * tests/platform/tenant-delete-cascade.integration.test.ts, which fills a
 * workspace with the Restrict edges populated and proves it still empties.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { Prisma } from "@prisma/client";

import { isConstraintBlock } from "../../scripts/delete-tenant";

const CLIENT_VERSION = "6.19.3";

/** A foreign-key block as PostgreSQL 16 and 17 raise it, through Prisma. */
function knownBlock(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    "Foreign key constraint violated on the constraint: `ClientInvoice_projectId_fkey`",
    { code: "P2003", clientVersion: CLIENT_VERSION },
  );
}

/**
 * A block as PostgreSQL 18 raises it: SQLSTATE 23001 restrict_violation, which
 * Prisma 6 does not map, so it arrives unmapped with the code in the message.
 * Shape copied from a real pglite run, which is where PE meets 18 today.
 */
function unmappedBlock(sqlstate: string): Prisma.PrismaClientUnknownRequestError {
  return new Prisma.PrismaClientUnknownRequestError(
    `ConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(` +
      `PostgresError { code: "${sqlstate}", message: "update or delete on table ` +
      `\\"Project\\" violates RESTRICT setting of foreign key constraint ` +
      `\\"ClientInvoice_projectId_fkey\\" on table \\"ClientInvoice\\"", ` +
      `severity: "ERROR" }), transient: false })`,
    { clientVersion: CLIENT_VERSION },
  );
}

describe("a Restrict block is the one error the delete loop may absorb", () => {
  test("P2003 is a block, which is what CI and production raise", () => {
    // Measured: clearing a workspace against PostgreSQL 17 with the documented
    // Restrict edges populated raised P2003 five times in the first pass and
    // nothing else, then finished in the second. If this stops counting as a
    // block, every workspace delete starts reporting a spurious first error.
    assert.equal(isConstraintBlock(knownBlock()), true);
  });

  test("an unmapped 23001 is a block, which is what PostgreSQL 18 raises", () => {
    // The reason this file exists rather than a database test: CI runs
    // postgres:16, so nothing in CI can reach this branch. pglite embeds 18
    // and raises it today, and PE will meet it on a real server eventually.
    assert.equal(isConstraintBlock(unmappedBlock("23001")), true);
  });

  test("an unmapped 23503 is a block too", () => {
    // The same violation under the code 16 and 17 use, in case it arrives
    // unmapped rather than as P2003.
    assert.equal(isConstraintBlock(unmappedBlock("23503")), true);
  });
});

describe("everything else is a real failure the delete must not hide", () => {
  test("a lost connection is not a block", () => {
    // The one that started this. Absorbing P1017 as though it were a Restrict
    // edge is how 229 dead queries reported themselves as one misleading
    // error at the end.
    assert.equal(
      isConstraintBlock(
        new Prisma.PrismaClientKnownRequestError("Server has closed the connection.", {
          code: "P1017",
          clientVersion: CLIENT_VERSION,
        }),
      ),
      false,
    );
  });

  test("a unique violation is not a block", () => {
    // P2002 is a constraint too, and deliberately does NOT count: nothing in
    // the pass loop can clear it, so retrying past it would spin and the
    // reason would be lost.
    assert.equal(
      isConstraintBlock(
        new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
          code: "P2002",
          clientVersion: CLIENT_VERSION,
        }),
      ),
      false,
    );
  });

  test("an unmapped error carrying no SQLSTATE is not a block", () => {
    assert.equal(
      isConstraintBlock(
        new Prisma.PrismaClientUnknownRequestError("something went wrong", {
          clientVersion: CLIENT_VERSION,
        }),
      ),
      false,
    );
  });

  test("an unmapped error naming an unrelated SQLSTATE is not a block", () => {
    // 42501 insufficient_privilege: precisely the kind of cause that used to
    // be swallowed and reported as a foreign-key complaint somewhere else.
    assert.equal(isConstraintBlock(unmappedBlock("42501")), false);
  });

  test("a plain error and a non-error are not blocks", () => {
    assert.equal(isConstraintBlock(new Error("Foreign key constraint violated")), false);
    assert.equal(isConstraintBlock("P2003"), false);
    assert.equal(isConstraintBlock(undefined), false);
  });
});
