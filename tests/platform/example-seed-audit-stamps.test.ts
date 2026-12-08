/**
 * What the guided example writes into the "who did this" columns.
 *
 * WHAT WAS WRONG. Six audit stamps in lib/example-project-seed.ts held the
 * literal string "example-producer": the approver on two hot-cost entries, the
 * resolver on a set issue, the compiler of the wrap packet, the capturer of the
 * learning record, and the verifier on the archive record. Every route that
 * writes one of those columns for real stores `session.id`, an AuthUser id, so
 * the example planted a value with the wrong shape into six audit trails at
 * once. It was visible on one page: the wrap archive table rendered
 * `by user ${verifiedByUserId.slice(0, 8)}` and a new workspace read
 * "by user example-". The other five were one render away from the same thing.
 *
 * The stamps now seed the workspace's own member, so each resolves to a real
 * name, and the archive table resolves the id through lib/owner-user.ts rather
 * than cutting eight characters off it.
 *
 * THE EXCEPTION. PortalTask.createdBy looks like the others and is not one. It
 * is a two-valued role: POST /api/admin/portal/[projectId]/tasks writes
 * "producer", POST /api/portal/projects/[projectId]/tasks writes "client",
 * and four read paths split the portal board on `createdBy === "client"`. The
 * person's name lives in createdByName beside it. A member id there would
 * match neither branch, so the example seeds the producer literal instead.
 *
 * PINNED HERE: source assertions, because a reseed is the only thing that
 * would surface a regression otherwise, and nothing reads five of these six
 * columns back to a screen yet.
 *
 * These columns stay bare Strings, NOT relations: AuthUser is a PLATFORM model
 * and every model here is tenant-SCOPED. See lib/owner-user.ts and
 * tests/platform/wrap-owner-assignment.integration.test.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test, { describe } from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

const SEED = "lib/example-project-seed.ts";
const ARCHIVE_PAGE = "app/app/production/projects/[id]/wrap/archive/page.tsx";

/** Every column in the seed that holds an AuthUser id. */
const AUDIT_STAMPS = [
  "approvedByUserId",
  "resolvedByUserId",
  "compiledByUserId",
  "capturedByUserId",
  "verifiedByUserId",
];

describe("the guided example stamps a real member, not a stand-in string", () => {
  for (const column of AUDIT_STAMPS) {
    test(column, () => {
      const assignments = [
        ...read(SEED).matchAll(new RegExp(`${column}:\\s*([^,}]+)`, "g")),
      ].map((match) => match[1].trim());
      assert.ok(
        assignments.length > 0,
        `the example seeds no ${column} at all, so nothing demonstrates the ` +
          `column`,
      );
      for (const value of assignments) {
        assert.equal(
          value,
          "membership.clerkUserId",
          `the example seeds ${column} as ${value}. Every route that writes ` +
            `this column stores session.id, so a literal string here is a ` +
            `value of the wrong shape sitting in an audit trail, and where ` +
            `one is rendered it read "by user example-".`,
        );
      }
    });
  }
});

test("the example task carries the producer role, not a member id", () => {
  // Scoped to the portal task's own upsert, because `createdBy` means two
  // different things in this one file: a free-text author on Treatment and
  // Script, and this role. A bare column-name search cannot tell them apart.
  const seed = read(SEED);
  const start = seed.indexOf('exampleId("portal-task")');
  assert.notEqual(start, -1, "the example seeds no portal task");
  const block = seed.slice(start, seed.indexOf("});", start));
  const assignments = [...block.matchAll(/[^A-Za-z]createdBy:\s*([^,}]+)/g)].map(
    (match) => match[1].trim(),
  );
  assert.equal(
    assignments.length,
    2,
    "the portal task must set createdBy in both the create and the update " +
      "branch, so a workspace seeded earlier is corrected on its next reseed",
  );
  for (const value of assignments) {
    assert.equal(
      value,
      '"producer"',
      `the example seeds PortalTask.createdBy as ${value}. This column is a ` +
        `role the portal filters on, not a user id: the admin route writes ` +
        `"producer" and the client route writes "client". Anything else ` +
        `matches neither branch.`,
    );
  }
});

test("the archive table prints the verifier's name, not eight characters", () => {
  const source = read(ARCHIVE_PAGE);
  assert.ok(
    /ownerLabel\s*\(/.test(source),
    `${ARCHIVE_PAGE} must resolve verifiedByUserId through ownerLabel so the ` +
      `Verified cell reads as the person who checked the archive.`,
  );
  // Anchored to the verifier: the page truncates other text legitimately.
  assert.ok(
    !/verifiedByUserId(?:\?)?\.slice\(/.test(source),
    `${ARCHIVE_PAGE} truncates the verifier id. Eight characters of a cuid ` +
      `is not a name, and eight characters of "example-producer" is a word ` +
      `cut in half.`,
  );
});
