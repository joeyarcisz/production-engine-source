/**
 * The three cross-project wrap queues, and one of them dropped projects.
 *
 * BILLING READINESS was the real defect. A snapshot is written every time
 * anyone presses Re-check, so one project holds as many as it has been checked.
 * The page wants the latest per project and got there by pulling the two
 * hundred most recent snapshots and deduping in JavaScript, under a comment
 * that read: "Simpler approach per plan: fetch latest 200 snapshots desc,
 * dedupe by projectId in JS. Mock data will rarely exceed 200 rows."
 *
 * Real data does. A workspace that re-checked one job two hundred times saw
 * that one job and nothing else, on a page whose entire claim is one row per
 * active project, and the missing projects were indistinguishable from projects
 * that had never been checked at all. Latest-per-project is now a groupBy the
 * database answers, riding @@index([tenantId, projectId, runAt]).
 *
 * CLOSEOUTS and COLLECTIONS were the milder half of the same family: whole-row
 * reads behind an `include:`, one of them with no cap at all, both feeding
 * tables that draw five to seven columns. They are projected and windowed now,
 * and both say when the list is shorter than the workspace.
 *
 * All three leave KNOWN_UNBOUNDED_DEBT in lib/list-payload-scan.ts with this
 * change, which is what stops them being re-registered instead of re-fixed.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

import { KNOWN_UNBOUNDED_DEBT } from "../../lib/list-payload-scan";

const BILLING = "app/app/wrap/billing/page.tsx";
const CLOSEOUTS = "app/app/wrap/closeouts/page.tsx";
const COLLECTIONS = "app/app/wrap/collections/page.tsx";
const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

describe("billing readiness shows every project, not every snapshot", () => {
  const source = read(BILLING);

  test("latest-per-project is asked of the database", () => {
    assert.match(
      source,
      /prisma\.billingReadinessSnapshot\.groupBy\(\{[\s\S]{0,200}?by: \["projectId"\]/,
      "one row per project has to come from a groupBy, or a busy project crowds the others out",
    );
    assert.match(
      source,
      /_max: \{ runAt: true \}/,
      "and the group has to carry its own latest run",
    );
  });

  test("the row window counts projects, because that is what the page lists", () => {
    assert.match(source, /const PROJECT_WINDOW = \d+;/);
    assert.match(
      source,
      /take: PROJECT_WINDOW \+ 1,/,
      "one extra row is how the page knows it is showing a window",
    );
    assert.match(source, /const windowed = latestRuns\.length > PROJECT_WINDOW;/);
    assert.match(source, /\{windowed\s*\?/, "and it must say so on the page");
  });

  test("the JS dedupe no longer stands in for the query", () => {
    // The Map survives, but only to collapse two Re-checks landing in the same
    // millisecond. It must not be reading from a bare recency window again.
    assert.doesNotMatch(
      source,
      /orderBy: \{ runAt: "desc" \},\s*take: \d+,/,
      "a plain take on snapshots ordered by recency is the bug this replaced",
    );
    assert.match(
      source,
      /where: \{ OR: pairs \}/,
      "the second read must fetch the grouped pairs, not a fresh recency slice",
    );
  });
});

describe("the wrap queues read only the columns they draw", () => {
  test("no queue pulls whole rows behind an include", () => {
    const offences: string[] = [];
    for (const file of [BILLING, CLOSEOUTS, COLLECTIONS]) {
      const source = read(file);
      // `select:` on a relation is fine and common; a top-level `include:` on
      // one of these list reads is the shape that pulls every column.
      for (const hit of source.matchAll(/^\s{6}include: \{/gm)) {
        offences.push(`${file}: ${hit[0].trim()}`);
      }
    }
    assert.deepEqual(
      offences,
      [],
      `these list reads pull every column of every row:\n${offences.join("\n")}`,
    );
  });

  test("both closeout tables are capped and say when they are", () => {
    const source = read(CLOSEOUTS);
    assert.match(source, /const CLOSEOUT_WINDOW = \d+;/);
    const takes = [...source.matchAll(/take: CLOSEOUT_WINDOW \+ 1,/g)];
    assert.equal(
      takes.length,
      2,
      `vendor and payroll closeouts each need their own cap; found ${takes.length}`,
    );
    assert.match(source, /const vendorWindowed = /);
    assert.match(source, /const payrollWindowed = /);
  });

  test("collections caps the table without touching the aging tiles", () => {
    const source = read(COLLECTIONS);
    assert.match(source, /const NOTE_WINDOW = \d+;/);
    assert.match(source, /take: NOTE_WINDOW \+ 1,/);
    // compileAgingSnapshot reads every note through two columns, which is why
    // the tiles stay exact while the table is windowed. If the page ever starts
    // deriving a tile from `notes`, this is the line that has to be revisited.
    assert.match(
      source,
      /const tiles = collectionsAgingTiles\(snapshot\);/,
      "the tiles must keep coming from the full-table snapshot, not the window",
    );
  });
});

describe("a fixed page does not go back on the register", () => {
  test("the three wrap queues are out of KNOWN_UNBOUNDED_DEBT", () => {
    const back = [BILLING, CLOSEOUTS, COLLECTIONS].filter(
      (file) => file in KNOWN_UNBOUNDED_DEBT,
    );
    assert.deepEqual(
      back,
      [],
      `these were fixed; re-registering is not the same as re-fixing: ${back.join(", ")}`,
    );
  });
});
