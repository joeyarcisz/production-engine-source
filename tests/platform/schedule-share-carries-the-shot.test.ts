/**
 * A shoot day schedule is read next to the shot list it was built from, and
 * the shared copy at /sds/[token] is the version anyone without a login gets.
 *
 * The producer's editor draws the shot on every block it is set on: number,
 * size, lens and movement. The shared copy selected no shot at all, so a 1st
 * AD holding the schedule that was actually sent could not tell which shot a
 * block was for, or line it up against the shot list sent with it.
 *
 * The two renderers were hand-written twins. The same file carried a second
 * pair, a private BLOCK_LABELS that had already drifted from the shared one:
 * MEAL_BREAK read "Meal Break" to the recipient and "Meal" to the producer.
 * Both now come from lib/printable-helpers.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

import { shotSummary, BLOCK_LABELS } from "../../lib/printable-helpers";

const SHARED_PAGE = "app/sds/[token]/page.tsx";
const EDITOR = "components/admin/production/ShootDayScheduleEditor.tsx";

const sharedSource = readFileSync(SHARED_PAGE, "utf8");
const editorSource = readFileSync(EDITOR, "utf8");

test("shotSummary reads as one line and drops what is not set", () => {
  assert.equal(
    shotSummary({
      shotNumber: "1A",
      size: "WS",
      lens: "32mm",
      movement: "Push In",
    }),
    "1A (WS) 32mm Push In",
  );
  assert.equal(
    shotSummary({ shotNumber: "4C", size: null, lens: null, movement: null }),
    "4C",
  );
  assert.equal(
    shotSummary({ shotNumber: "2B", size: null, lens: "50mm", movement: null }),
    "2B 50mm",
  );
  // A block with no shot is most blocks: crew call, meal, company move.
  assert.equal(shotSummary(null), null);
  assert.equal(shotSummary(undefined), null);
});

test("the shared schedule reads the shot, not just the block", () => {
  assert.match(
    sharedSource,
    /shot: \{\s*select: \{/,
    `${SHARED_PAGE} does not select the block's shot, so nothing it prints can name one`,
  );
  for (const column of ["shotNumber", "size", "lens", "movement"]) {
    assert.match(
      sharedSource,
      new RegExp(`${column}: true`),
      `${SHARED_PAGE} does not read ${column}`,
    );
  }
});

test("both renderers draw the shot line from the one helper", () => {
  assert.match(sharedSource, /shotSummary\(block\.shot\)/);
  assert.match(editorSource, /shotSummary\(block\.shot\)/);
  // Neither may rebuild the string by hand, which is how they came apart.
  for (const [file, source] of [
    [SHARED_PAGE, sharedSource],
    [EDITOR, editorSource],
  ] as const) {
    assert.doesNotMatch(
      source,
      /block\.shot\.size \?/,
      `${file} assembles the shot line itself instead of calling shotSummary`,
    );
  }
});

test("BLOCK_LABELS is declared once in the repo", () => {
  // A private copy is what let the recipient's word and the producer's word
  // drift apart without anything failing.
  const hits = execFileSync(
    "git",
    // `:!tests/` excludes this file from its own search. The pattern below
    // is a string literal in this test's source, so an unscoped grep matches
    // the guard itself and the assertion can never pass, no matter how clean
    // the app code is. Scoping it also keeps a fixture copy inside a test
    // from counting: the drift this guards against is between the surfaces
    // that render a label to a person.
    [
      "grep",
      "-l",
      "-E",
      "(export )?const BLOCK_LABELS",
      "--",
      "*.ts",
      "*.tsx",
      ":!tests/",
    ],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter(Boolean);
  assert.deepEqual(
    hits,
    ["lib/printable-helpers.ts"],
    `BLOCK_LABELS is declared in ${hits.join(", ")}; it belongs only in lib/printable-helpers.ts`,
  );
});

test("every schedule block type still has a label", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const block = schema.match(/enum ScheduleBlockType \{([^}]*)\}/);
  assert.ok(block, "ScheduleBlockType is gone from the schema");
  const values = block![1].split("\n").map((l) => l.trim()).filter(Boolean);
  assert.ok(values.length >= 10, `parsed only ${values.length} block types`);
  const unlabelled = values.filter((v) => !(v in BLOCK_LABELS));
  assert.deepEqual(
    unlabelled,
    [],
    `${unlabelled.join(", ")} would print to a recipient as the raw enum`,
  );
});
