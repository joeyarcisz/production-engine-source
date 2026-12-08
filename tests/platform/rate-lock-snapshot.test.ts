import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { computeVariance, lockSnapshotFields } from "../../lib/people/lock-event";

/**
 * Standing vs Locked is the surface that tells a producer they paid someone
 * above or below that person's own rate. It reads three columns on Booking,
 * ProjectCast, and DealMemo, and until lib/people/lock-event.ts existed, no
 * write path filled the card FK on any of the three, and two of the three
 * filled nothing at all. The demo seed had them filled, so the feature looked
 * correct in the only tenant anyone demoed.
 *
 * These hold the write paths to actually writing, and hold the snapshot to
 * being taken once. Re-snapshotting on a later edit would restate a June
 * variance against September's standing card, which reports a decision the
 * producer never made.
 */

function readCode(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const WRITE_PATHS = [
  "app/api/production/projects/[id]/bookings/route.ts",
  "app/api/projects/[projectId]/bookings/[bookingId]/route.ts",
  "app/api/production/projects/[id]/cast/route.ts",
  "app/api/production/projects/[id]/cast/[pcId]/route.ts",
  "app/api/pre-pro/deal-memos/route.ts",
  "app/api/pre-pro/deal-memos/[id]/route.ts",
];

test("every route that locks a rate takes the snapshot through the shared module", () => {
  for (const path of WRITE_PATHS) {
    const code = readCode(path);
    assert.match(
      code,
      /from "@\/lib\/people\/lock-event"/,
      `${path} locks a rate without consulting the standing card`,
    );
    assert.match(
      code,
      /lockSnapshotFields\(/,
      `${path} imports the module but never persists the snapshot`,
    );
  }
});

test("no route hand-rolls the snapshot off a rate-card list again", () => {
  for (const path of WRITE_PATHS) {
    const code = readCode(path);
    assert.doesNotMatch(
      code,
      /rateCards\[0\]/,
      `${path} picks a rate card by list position, which ignores the service`,
    );
    assert.doesNotMatch(
      code,
      /standingDayRateCentsAtLock:\s*(?!true\b)/,
      `${path} sets the cents column directly, so the card FK stays null`,
    );
  }
});

/**
 * The keys of the object literal that starts at `from`, at depth 1 only.
 * A `select` nested inside an `include` is a different query's projection and
 * says nothing about which columns the outer row carries.
 */
function topLevelKeys(code: string, from: number): string[] {
  const open = code.indexOf("{", from);
  if (open === -1) return [];
  const keys: string[] = [];
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    const char = code[i];
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) break;
    } else if (depth === 1 && /[A-Za-z_]/.test(char)) {
      const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(code.slice(i));
      if (word && code.slice(i + word[0].length).trimStart().startsWith(":")) {
        keys.push(word[0]);
        i += word[0].length;
      }
    }
  }
  return keys;
}

test("a route that guards on the snapshot actually fetched it", () => {
  for (const path of WRITE_PATHS) {
    const code = readCode(path);
    const guard = /(\w+)\.standingRateCardIdAtLock == null/.exec(code);
    if (!guard) continue;
    const assignment = new RegExp(
      `const ${guard[1]} = await prisma\\.\\w+\\.findFirst\\(`,
    ).exec(code);
    assert.ok(
      assignment,
      `${path} guards on ${guard[1]} but that row is not fetched by findFirst`,
    );
    const keys = topLevelKeys(code, assignment.index + assignment[0].length);
    if (!keys.includes("select")) continue;
    assert.match(
      code.slice(assignment.index, assignment.index + 400),
      /standingRateCardIdAtLock:\s*true/,
      `${path} projects ${guard[1]} without the guard column, so the guard always reads undefined and re-snapshots on every edit`,
    );
  }
});

test("the update paths snapshot once rather than on every edit", () => {
  for (const path of WRITE_PATHS.filter((p) => /\[\w+\]\/route\.ts$/.test(p))) {
    const code = readCode(path);
    if (!/lockSnapshotFields\(/.test(code)) continue;
    assert.match(
      code,
      /standingRateCardIdAtLock == null/,
      `${path} re-snapshots on edit, restating an old variance against today's standing card`,
    );
  }
});

test("a card with no day rate snapshots nothing rather than a zero", () => {
  assert.deepEqual(
    lockSnapshotFields({
      standingRateCardId: null,
      standingDayRateCentsAtLock: null,
      varianceCents: null,
      requiresRationale: false,
    }),
    {},
  );
  assert.deepEqual(
    lockSnapshotFields({
      standingRateCardId: "card_1",
      standingDayRateCentsAtLock: 175_000,
      varianceCents: 10_000,
      requiresRationale: true,
    }),
    { standingRateCardIdAtLock: "card_1", standingDayRateCentsAtLock: 175_000 },
  );
});

test("variance is signed cents, and absent when there is nothing to compare", () => {
  assert.equal(computeVariance(185_000, 175_000), 10_000);
  assert.equal(computeVariance(165_000, 175_000), -10_000);
  assert.equal(computeVariance(175_000, 175_000), 0);
  assert.equal(computeVariance(null, 175_000), null);
  assert.equal(computeVariance(185_000, null), null);
});

test("an empty snapshot spread cannot erase an existing one", () => {
  const existing = { standingRateCardIdAtLock: "card_1", standingDayRateCentsAtLock: 175_000 };
  const merged = {
    ...existing,
    ...lockSnapshotFields({
      standingRateCardId: null,
      standingDayRateCentsAtLock: null,
      varianceCents: null,
      requiresRationale: false,
    }),
  };
  assert.deepEqual(merged, existing);
});
