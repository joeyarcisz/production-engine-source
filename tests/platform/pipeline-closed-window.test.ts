/**
 * The pipeline board shipped every closed opportunity a workspace ever had.
 *
 * `/app/pipeline` read `opportunity.findMany({ where: { deletedAt: null } })`
 * with no cap, pulling each row's contact, six activities, four estimates and
 * four briefs across the wire. Active work is bounded by what a producer can
 * carry. Won, lost and deferred work only accumulates: it is the record of
 * every job the workspace ever quoted, and the board draws all of it as three
 * collapsed rows showing a count and a dollar range.
 *
 * So the rows are a recent window and the numbers come from a groupBy over the
 * whole table. Bounding rows you are not going to draw costs nothing; bounding
 * the NUMBER would have been a lie, and this file's job is to keep those two
 * halves from drifting apart: a window with no totals under-reports the
 * business, and totals with no window put the payload back.
 *
 * lib/opportunity-stage-groups.ts is what makes the split safe: it is keyed
 * `Record<OpportunityStage, ...>`, so a tenth stage added to the Prisma enum
 * fails the typecheck there rather than falling into neither query and
 * vanishing off the board.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { OpportunityStage } from "@prisma/client";
import {
  ACTIVE_OPPORTUNITY_STAGES,
  CLOSED_OPPORTUNITY_STAGES,
  OPPORTUNITY_STAGE_GROUP,
} from "../../lib/opportunity-stage-groups";

const REPO_ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), "utf8");

const PAGE = read("app/app/pipeline/page.tsx");
const BOARD = read("components/admin/KanbanBoard.tsx");

describe("closed opportunities are a window with true totals", () => {
  test("every stage in the Prisma enum is placed on one side or the other", () => {
    const enumValues = Object.values(OpportunityStage) as string[];
    const placed = [...ACTIVE_OPPORTUNITY_STAGES, ...CLOSED_OPPORTUNITY_STAGES];
    assert.deepEqual(
      [...placed].sort(),
      [...enumValues].sort(),
      "a stage in neither group loads on no query and disappears from the board",
    );
    assert.equal(
      new Set(placed).size,
      placed.length,
      "a stage in both groups loads twice and renders as a duplicate card",
    );
    for (const stage of enumValues) {
      assert.ok(
        OPPORTUNITY_STAGE_GROUP[stage as OpportunityStage],
        `${stage} has no group`,
      );
    }
  });

  test("WON, LOST and DEFERRED are the closed side", () => {
    // The board's own CLOSED_STAGES list is the lowercase half of this. If the
    // two ever disagree, a stage loads through the closed query and then finds
    // no summary row to render in.
    assert.deepEqual([...CLOSED_OPPORTUNITY_STAGES].sort(), [
      "DEFERRED",
      "LOST",
      "WON",
    ]);
    assert.match(
      BOARD,
      /const CLOSED_STAGES = \["won", "lost", "deferred"\] as const;/,
    );
  });

  test("the page reads the two halves through the shared stage groups", () => {
    assert.match(PAGE, /from "@\/lib\/opportunity-stage-groups"/);
    assert.match(PAGE, /stage: \{ in: ACTIVE_OPPORTUNITY_STAGES \}/);
    assert.match(PAGE, /stage: \{ in: CLOSED_OPPORTUNITY_STAGES \}/);
  });

  test("the closed read is capped unless the producer asks for all of it", () => {
    assert.match(
      PAGE,
      /const CLOSED_WINDOW = \d+;/,
      "the window has to be a named number, not a literal buried in the query",
    );
    const window = Number(PAGE.match(/const CLOSED_WINDOW = (\d+);/)?.[1]);
    assert.ok(
      window > 0 && window <= 100,
      `CLOSED_WINDOW is ${window}; a window that large is the whole table again`,
    );
    assert.match(
      PAGE,
      /showingAllClosed \? \{\} : \{ take: CLOSED_WINDOW \}/,
      "the cap applies on the default load and lifts on ?closed=all",
    );
    assert.match(PAGE, /searchParams\).closed === "all"/);
  });

  test("the counts and dollars come from a groupBy over the whole table", () => {
    // Summing the loaded window instead would report the workspace's won
    // revenue as whatever happened to fit in the window.
    const groupBy = PAGE.slice(PAGE.indexOf("prisma.opportunity.groupBy("));
    assert.ok(
      groupBy.startsWith("prisma.opportunity.groupBy("),
      "the page no longer groups closed opportunities",
    );
    // The call's own options object is the only one here that closes on `}),`;
    // the nested `_count` and `_sum` objects close on `},`.
    const call = groupBy.slice(0, groupBy.indexOf("}),") + 3);
    assert.match(call, /by: \["stage"\]/);
    assert.match(call, /stage: \{ in: CLOSED_OPPORTUNITY_STAGES \}/);
    assert.match(call, /_count: \{ _all: true \}/);
    assert.match(call, /_sum: \{ valueLowCents: true, valueHighCents: true \}/);
    assert.doesNotMatch(
      call,
      /\btake:/,
      "a capped groupBy would under-count the very thing it exists to count",
    );
  });

  test("the board prefers the server totals and says what it is showing", () => {
    assert.match(BOARD, /closedTotals\?: ClosedStageTotal\[\];/);
    assert.match(
      BOARD,
      /const total = closedTotals\?\.find\(\(item\) => item\.stage === stage\);/,
    );
    assert.match(
      BOARD,
      /const older = count - opps\.length;/,
      "the board has to know how many rows it is not showing",
    );
    assert.match(BOARD, /older > 0 && !showingAllClosed/);
    assert.match(BOARD, /\/app\/pipeline\?closed=all/);
  });

  test("the closed rows are not filtered by the workspace mode", () => {
    // `grouped` applies the mode filter, which describes live work. Reading
    // closed history through it made the Won count change when a producer
    // switched modes, with nothing on screen explaining the new number.
    const section = BOARD.slice(BOARD.indexOf("{CLOSED_STAGES.map("));
    const row = section.slice(0, section.indexOf("{/* Slide-out panel */}"));
    assert.match(
      row,
      /const opps = opportunities\.filter\(\(item\) => item\.stage === stage\);/,
    );
    assert.doesNotMatch(row, /grouped\.get\(stage\)/);
  });
});
