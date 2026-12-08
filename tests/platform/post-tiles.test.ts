/**
 * The workspace Post page's four tiles (app/app/traffic/page.tsx).
 *
 * Each tile's number leaves the guided example out, as every count and money
 * total does, while the lists under the tiles keep the example rows. A new
 * workspace therefore read "Rights expiring 30d: 0" above a list of example
 * rights running out that month. Each tile now says how many example rows it
 * left out. These tests hold the two counts to the same window and job rule,
 * and the page to showing the note on all four tiles.
 *
 * tests/platform/example-jobs-seed.integration.test.ts proves on a real schema
 * that the two filters split every row with nothing counted twice.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  EXAMPLE_ID_PREFIX,
  EXAMPLE_ROW_LABEL,
  EXCLUDE_EXAMPLE_PROJECT_WHERE,
  ONLY_EXAMPLE_PROJECT_WHERE,
} from "../../lib/example-project";
import {
  DELIVERIES_TILE_DAYS,
  RIGHTS_TILE_DAYS,
  postTileExampleNote,
  postTileWheres,
} from "../../lib/post-tiles";

const PAGE = readFileSync(new URL("../../app/app/traffic/page.tsx", import.meta.url), "utf8");
const NOW = new Date("2026-12-08T18:00:00.000Z");
const DAY_MS = 86_400_000;

/** Swap the example filter for a placeholder so the rest can be compared. */
function withoutExampleFilter(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value)
      .replaceAll(JSON.stringify(EXCLUDE_EXAMPLE_PROJECT_WHERE), '"EXAMPLE_FILTER"')
      .replaceAll(JSON.stringify(ONLY_EXAMPLE_PROJECT_WHERE), '"EXAMPLE_FILTER"'),
  );
}

test("the example count reads the same window and jobs as the number above it", () => {
  const real = postTileWheres("real", NOW);
  const example = postTileWheres("example", NOW);

  assert.notDeepEqual(real, example, "the two sides must differ in their example filter");
  assert.deepEqual(withoutExampleFilter(real), withoutExampleFilter(example));
  assert.match(JSON.stringify(real), /"isExample":false/);
  assert.match(JSON.stringify(example), /"isExample":true/);
});

test("the rights tile reads 30 days ahead and the deliveries tile 7 days back", () => {
  const real = postTileWheres("real", NOW);
  assert.equal(RIGHTS_TILE_DAYS, 30);
  assert.equal(DELIVERIES_TILE_DAYS, 7);
  assert.deepEqual(real.rightsExpiringSoon.endsAt, {
    gte: NOW,
    lte: new Date(NOW.getTime() + 30 * DAY_MS),
  });
  assert.deepEqual(real.deliveriesLast7d.deliveredAt, {
    gte: new Date(NOW.getTime() - 7 * DAY_MS),
  });
});

test("a closed job's rights still count, while its versions, QC and deliveries do not", () => {
  const real = JSON.stringify(postTileWheres("real", NOW));
  // Rights keep closed jobs through the phase branch; the others require a
  // live job with no deletedAt.
  assert.match(real, /"rightsExpiringSoon":\{"project":\{"AND":\[\{"OR":\[\{"deletedAt":null\},\{"phase":"closed"\}\]\}/);
  for (const tile of ["versions", "openQCPasses", "deliveriesLast7d"]) {
    const where = JSON.stringify(postTileWheres("real", NOW)[tile as "versions"]);
    assert.doesNotMatch(where, /"phase":"closed"/, `${tile} must not keep closed jobs`);
    assert.match(where, /\{"deletedAt":null\}/, `${tile} must require a live job`);
  }
});

test("the example-only filter is the exact complement of the exclusion filter", () => {
  assert.deepEqual(EXCLUDE_EXAMPLE_PROJECT_WHERE, {
    isExample: false,
    id: { not: { startsWith: EXAMPLE_ID_PREFIX } },
  });
  assert.deepEqual(ONLY_EXAMPLE_PROJECT_WHERE, {
    OR: [{ isExample: true }, { id: { startsWith: EXAMPLE_ID_PREFIX } }],
  });
});

test("the note says how many example rows a tile left out, and nothing when there are none", () => {
  assert.equal(postTileExampleNote(0, EXAMPLE_ROW_LABEL), null);
  assert.equal(postTileExampleNote(-1, EXAMPLE_ROW_LABEL), null);
  assert.equal(postTileExampleNote(1, EXAMPLE_ROW_LABEL), "+1 example");
  assert.equal(postTileExampleNote(3, EXAMPLE_ROW_LABEL), "+3 example");
});

test("the Post page shows the example note on all four tiles", () => {
  assert.match(PAGE, /postTileWheres\("real", now\)/);
  assert.match(PAGE, /postTileWheres\("example", now\)/);
  for (const label of [
    "Total versions",
    "Open QC passes",
    "Rights expiring 30d",
    "Deliveries last 7d",
  ]) {
    // Up to the next <Tile, not the next ">": the rights tile's
    // urgent={rightsExpiringSoon > 0} has one inside it.
    const tile = new RegExp(`<Tile\\s+label="${label}"(?:(?!<Tile)[\\s\\S])*?exampleNote=\\{note\\(`);
    assert.match(PAGE, tile, `the ${label} tile must show its example note`);
  }
  // The red alarm stays on the producer's own rights only: fictional rights
  // must not paint a real workspace's tile red.
  assert.match(PAGE, /urgent=\{rightsExpiringSoon > 0\}/);
});

test("the recent deliveries list no longer claims a seven-day cut it does not make", () => {
  assert.doesNotMatch(PAGE, /older than a week drop off this list/);
  assert.match(PAGE, /This list shows the ten most recent\./);
  assert.match(PAGE, /take: 10,/);
});
