import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

/**
 * A producer builds an estimate by typing a row and then correcting it. Before
 * this suite the row was write-once: `components/admin/LineItemRow.tsx`
 * rendered the name as a static `<span>`, offered no category control, no rate
 * type control, and no way to move a row. The only correction available was
 * delete-and-re-add, which loses the row's id and its place in the order.
 *
 * These tests pin the four affordances and the ONE thing that makes reordering
 * mean anything: that the order the producer sees survives a reload and a
 * second producer adding a row at the same time.
 */

// ─────────────────────────────────────────────────────────────
// 1. The row can be corrected in place
// ─────────────────────────────────────────────────────────────

test("the line item name is an editable control, not a static label", () => {
  const source = read("components/admin/LineItemRow.tsx");

  // The static label is allowed to survive, but only as the read-only branch.
  // Rendering it unconditionally is what made a hand-typed line write-once:
  // the only way to fix a name was to delete the row and add it back, which
  // lost the row's id and its place in the order.
  assert.match(
    source,
    /\)\s*:\s*\(\s*<span className="truncate">\{item\.name\}<\/span>\s*\)/,
    "the static name label must be the read-only branch of a ternary, not the only rendering",
  );
  assert.match(
    source,
    /editableIdentity \? \(/,
    "the row must choose between an editable name and a static one",
  );
  assert.match(
    source,
    /value=\{item\.name\}/,
    "the row must bind an input to item.name",
  );
  assert.match(
    source,
    /handleChange\("name"/,
    "editing the name must flow through the row's own change handler",
  );
});

test("the line item can be moved to a different section", () => {
  const source = read("components/admin/LineItemRow.tsx");

  assert.match(
    source,
    /handleChange\("category"/,
    "the row must be able to change its own category, which is the section it prints under",
  );
  assert.match(
    source,
    /categoryOptions/,
    "the row needs the caller's category list to offer sections",
  );
});

test("the line item rate type can be switched without deleting the row", () => {
  const source = read("components/admin/LineItemRow.tsx");

  assert.match(
    source,
    /value=\{item\.rateType\}/,
    "a producer must be able to switch a line between flat, per-day and per-mile in place",
  );
  assert.match(
    source,
    /rateTypeOptions/,
    "the row needs the caller's rate type list",
  );
  assert.match(
    source,
    /convertUnitRateForRateType/,
    "switching the rate type must convert the rate, not reinterpret its digits",
  );
});

test("switching rate type carries the rate across the unit change", async () => {
  const { convertUnitRateForRateType } = await import(
    "../../lib/estimate-line-math"
  );

  // Within one unit domain the amount is the producer's, untouched.
  assert.equal(convertUnitRateForRateType(1200, "DAY", "FLAT"), 1200);
  assert.equal(convertUnitRateForRateType(1200, "HOUR", "WEEKLY"), 1200);

  // PER_MILE holds cents per mile. A $1,200/day rate carried across raw would
  // have read as $12.00/mile, a hundredfold error the producer never typed.
  assert.equal(convertUnitRateForRateType(1200, "DAY", "PER_MILE"), 120_000);
  assert.equal(convertUnitRateForRateType(120_000, "PER_MILE", "DAY"), 1200);
  assert.equal(convertUnitRateForRateType(67, "PER_MILE", "FLAT"), 0.67);

  // Percent is not an amount of money. 1200 carried across would quote 1200%,
  // so the rate resets and the producer retypes it.
  assert.equal(convertUnitRateForRateType(1200, "DAY", "PERCENT_OF_TOTAL"), 0);
  assert.equal(convertUnitRateForRateType(20, "PERCENT_OF_TOTAL", "DAY"), 0);
  // Percent to percent keeps the number: both sides mean the same thing.
  assert.equal(
    convertUnitRateForRateType(20, "PERCENT_OF_TOTAL", "PERCENT_OF_BTL"),
    20,
  );
});

test("a rate that survives a round trip through per-mile is unchanged", async () => {
  const { convertUnitRateForRateType } = await import(
    "../../lib/estimate-line-math"
  );

  for (const dollars of [1200, 99.99, 0.67, 1234.56, 0]) {
    const asPerMile = convertUnitRateForRateType(dollars, "DAY", "PER_MILE");
    const back = convertUnitRateForRateType(asPerMile, "PER_MILE", "DAY");
    assert.equal(back, dollars, `${dollars} did not survive the round trip`);
  }
});

test("the row exposes move affordances", () => {
  const source = read("components/admin/LineItemRow.tsx");

  assert.match(source, /onMoveUp/, "the row must accept a move-up handler");
  assert.match(source, /onMoveDown/, "the row must accept a move-down handler");
  assert.match(
    source,
    /aria-label=\{`Move \$\{item\.name\}/,
    "the move controls must be labelled for assistive tech",
  );
});

test("the builder wires identity editing and reordering into the row", () => {
  const source = read("app/app/estimates/EstimateBuilder.tsx");

  assert.match(
    source,
    /categoryOptions=/,
    "EstimateBuilder must pass the category list to LineItemRow",
  );
  assert.match(
    source,
    /rateTypeOptions=/,
    "EstimateBuilder must pass the rate type list to LineItemRow",
  );
  assert.match(
    source,
    /onMoveUp=/,
    "EstimateBuilder must wire the move-up handler",
  );
  assert.match(
    source,
    /onMoveDown=/,
    "EstimateBuilder must wire the move-down handler",
  );
});

// ─────────────────────────────────────────────────────────────
// 2. Moving a row is a pure, testable operation
// ─────────────────────────────────────────────────────────────

type Line = { name: string; category: string };

const SAMPLE: Line[] = [
  { name: "Director", category: "ABOVE_THE_LINE" },
  { name: "Gaffer", category: "CREW" },
  { name: "Producer", category: "ABOVE_THE_LINE" },
  { name: "Grip", category: "CREW" },
  { name: "1st AC", category: "CREW" },
];

test("moving a row up swaps it with the previous row in its OWN section", async () => {
  const { moveLineWithinSection } = await import("../../lib/estimate-line-order");

  // "Producer" is at flat index 2 but is the second ABOVE_THE_LINE row. The
  // builder renders rows grouped by category, so moving it up must swap it
  // with "Director" at index 0, not with the "Gaffer" that sits between them
  // in the flat array and prints in a different section entirely.
  const moved = moveLineWithinSection(SAMPLE, 2, -1);

  assert.deepEqual(
    moved.map((l) => l.name),
    ["Producer", "Gaffer", "Director", "Grip", "1st AC"],
    "the swap must be with the previous row of the same category",
  );
  // Every other row keeps its position, so no other section is disturbed.
  assert.equal(moved[1].name, "Gaffer");
  assert.equal(moved[3].name, "Grip");
});

test("moving a row down swaps it with the next row in its own section", async () => {
  const { moveLineWithinSection } = await import("../../lib/estimate-line-order");

  const moved = moveLineWithinSection(SAMPLE, 1, 1);
  assert.deepEqual(
    moved.map((l) => l.name),
    ["Director", "Grip", "Producer", "Gaffer", "1st AC"],
  );
});

test("the first and last row of a section cannot be moved past its edge", async () => {
  const { moveLineWithinSection, canMoveLineWithinSection } = await import(
    "../../lib/estimate-line-order"
  );

  assert.equal(canMoveLineWithinSection(SAMPLE, 0, -1), false);
  assert.equal(canMoveLineWithinSection(SAMPLE, 4, 1), false);
  assert.equal(canMoveLineWithinSection(SAMPLE, 2, -1), true);
  assert.equal(canMoveLineWithinSection(SAMPLE, 1, 1), true);

  // A refused move returns the same order rather than corrupting the array.
  assert.deepEqual(
    moveLineWithinSection(SAMPLE, 0, -1).map((l) => l.name),
    SAMPLE.map((l) => l.name),
  );
  assert.deepEqual(
    moveLineWithinSection(SAMPLE, 4, 1).map((l) => l.name),
    SAMPLE.map((l) => l.name),
  );
});

test("moving a row never adds, drops or duplicates a row", async () => {
  const { moveLineWithinSection } = await import("../../lib/estimate-line-order");

  for (let i = 0; i < SAMPLE.length; i++) {
    for (const dir of [-1, 1] as const) {
      const moved = moveLineWithinSection(SAMPLE, i, dir);
      assert.equal(moved.length, SAMPLE.length);
      assert.deepEqual(
        [...moved].map((l) => l.name).sort(),
        [...SAMPLE].map((l) => l.name).sort(),
      );
    }
  }
});

test("an out-of-range index is refused rather than silently reordering", async () => {
  const { moveLineWithinSection, canMoveLineWithinSection } = await import(
    "../../lib/estimate-line-order"
  );

  assert.equal(canMoveLineWithinSection(SAMPLE, -1, 1), false);
  assert.equal(canMoveLineWithinSection(SAMPLE, 99, -1), false);
  assert.deepEqual(
    moveLineWithinSection(SAMPLE, 99, -1).map((l) => l.name),
    SAMPLE.map((l) => l.name),
  );
});

// ─────────────────────────────────────────────────────────────
// 3. The order the producer sees has to survive a reload
// ─────────────────────────────────────────────────────────────

/**
 * Order is stored in EstimateLineItem.sortOrder, and the builder's save
 * rewrites it from the array index on every write, so a dense 0..n-1 sequence
 * is the steady state. The failure mode is the rows that did NOT come from a
 * builder save: `POST /api/estimates/[id]/items` stamped every row it created
 * with sortOrder 0. Read back with `orderBy: { sortOrder: "asc" }` alone, a
 * pile of ties is returned in whatever order Postgres feels like, so the
 * producer's order changed on reload for reasons they could not see.
 */

/**
 * `app/api/estimates/[id]/duplicate/route.ts` reads line items the same way and
 * has the same tie problem, but it is owned by another change in flight, so it
 * is deliberately not in this list rather than edited from two directions.
 */
const ESTIMATE_LINE_ITEM_READS: Array<[file: string, why: string]> = [
  ["app/api/estimates/[id]/route.ts", "the builder's own load"],
  ["app/api/estimates/public/[token]/route.ts", "the client-facing portal API"],
  ["app/api/estimates/[id]/convert/route.ts", "converting to a project budget"],
  ["app/estimate/[token]/page.tsx", "the client-facing portal page"],
  ["lib/estimate-response.ts", "the estimate response payload"],
];

test("every estimate line item read orders deterministically", () => {
  for (const [file, why] of ESTIMATE_LINE_ITEM_READS) {
    const source = read(file);
    assert.doesNotMatch(
      source,
      /orderBy:\s*\{\s*sortOrder:\s*"asc"\s*\}/,
      `${file} (${why}) orders on sortOrder alone, so rows that share a sortOrder come back in an arbitrary order`,
    );
    assert.match(
      source,
      /orderBy:\s*\[\s*\{\s*sortOrder:\s*"asc"\s*\}\s*,\s*\{\s*createdAt:\s*"asc"\s*\}\s*\]/,
      `${file} (${why}) must break sortOrder ties on createdAt so a reload cannot reshuffle the rows`,
    );
  }
});

test("a row added through the items route appends instead of colliding at zero", () => {
  const source = read("app/api/estimates/[id]/items/route.ts");

  assert.doesNotMatch(
    source,
    /sortOrder:\s*input\.sortOrder\s*\?\?\s*0/,
    "defaulting to 0 put every appended row at the top and tied it with every other appended row",
  );
  assert.match(
    source,
    /nextSortOrder/,
    "the route must compute the next free sort position",
  );
});

test("two rows appended concurrently get distinct, stable positions", async () => {
  const { nextSortOrder } = await import("../../lib/estimate-line-order");

  assert.equal(nextSortOrder([]), 0);
  assert.equal(nextSortOrder([{ sortOrder: 0 }]), 1);
  assert.equal(nextSortOrder([{ sortOrder: 0 }, { sortOrder: 4 }]), 5);

  // The real concurrency shape: two producers each append to a 3-row estimate.
  // Whichever write lands second sees the first row and lands after it, so the
  // two rows never share a position and the order is the order they arrived.
  const existing = [{ sortOrder: 0 }, { sortOrder: 1 }, { sortOrder: 2 }];
  const first = nextSortOrder(existing);
  const second = nextSortOrder([...existing, { sortOrder: first }]);
  assert.equal(first, 3);
  assert.equal(second, 4);
  assert.notEqual(first, second);
});

test("nextSortOrder stays inside the column's validated range", async () => {
  const { nextSortOrder, MAX_SORT_ORDER } = await import(
    "../../lib/estimate-line-order"
  );

  // The bulk-sync Zod schema caps sortOrder at 9_999. An append that ran past
  // that would start 400ing the very next save of the whole estimate.
  assert.equal(MAX_SORT_ORDER, 9_999);
  assert.equal(nextSortOrder([{ sortOrder: MAX_SORT_ORDER }]), MAX_SORT_ORDER);
  assert.equal(nextSortOrder([{ sortOrder: 12_000 }]), MAX_SORT_ORDER);
});
