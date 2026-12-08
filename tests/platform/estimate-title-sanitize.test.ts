import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  toPublicClientNotes,
  toPublicEstimateTitle,
  toPublicLineItem,
} from "../../lib/estimate-portal";

/**
 * `.claude/rules/critical.md` bans the em dash from client-facing copy, and
 * this app enforces it at the READ boundary rather than on write, so what a
 * producer typed is never rewritten in the database (lib/estimate-portal.ts
 * records that reasoning).
 *
 * The rule was applied to line-item names and not to the title above them, so
 * an estimate could reach a client with a clean body under a heading that
 * still carried the character. These hold both halves, and hold every
 * client-facing surface to using the helper rather than the raw column.
 */

// Built from the code point so this file passes the repo's own literal-glyph
// guard, same as lib/text-sanitize.ts.
const EM = String.fromCharCode(0x2014);
const HORIZONTAL_BAR = String.fromCharCode(0x2015);

test("an estimate title is normalized for a client", () => {
  assert.equal(
    toPublicEstimateTitle(`Northstar Launch ${EM} Option A`),
    "Northstar Launch - Option A",
  );
  assert.equal(
    toPublicEstimateTitle(`Q3 Brand Film${EM}Director's Cut`),
    "Q3 Brand Film - Director's Cut",
  );
  assert.equal(
    toPublicEstimateTitle(`Spot ${HORIZONTAL_BAR} Revision 2`),
    "Spot - Revision 2",
    "the horizontal bar is the same offence as the em dash",
  );
});

test("a clean title passes through untouched", () => {
  assert.equal(
    toPublicEstimateTitle("Northstar Launch - Option A"),
    "Northstar Launch - Option A",
  );
  assert.equal(
    toPublicEstimateTitle("Camera Package (2 day)"),
    "Camera Package (2 day)",
  );
});

test("an absent title stays absent rather than becoming a string", () => {
  assert.equal(toPublicEstimateTitle(null), null);
  assert.equal(toPublicEstimateTitle(undefined), undefined);
});

test("line-item names are still normalized", () => {
  const item = toPublicLineItem({
    id: "x",
    name: `Camera Operator ${EM} Event Day`,
    category: "CREW" as never,
    rateType: "DAY",
    unitRate: 850,
    quantity: 1,
    days: 2,
    lineTotal: 1700,
  });
  assert.equal(item.name, "Camera Operator - Event Day");
});

test("the client note is normalized like everything around it", () => {
  assert.equal(
    toPublicClientNotes(`Travel is billed at cost ${EM} receipts attached.`),
    "Travel is billed at cost - receipts attached.",
  );
  assert.equal(
    toPublicClientNotes("Two shoot days, one travel day."),
    "Two shoot days, one travel day.",
  );
  assert.equal(toPublicClientNotes(null), null);
  assert.equal(toPublicClientNotes(undefined), undefined);
});

test("no client-facing surface reads the raw client note", () => {
  const surfaces = [
    "app/estimate/[token]/page.tsx",
    "app/api/estimates/public/[token]/route.ts",
    "lib/estimate-print.tsx",
  ];
  for (const file of surfaces) {
    const source = readFileSync(file, "utf8");
    assert.match(
      source,
      /toPublicClientNotes/,
      `${file} shows a client the note block and must normalize it`,
    );
    assert.doesNotMatch(
      source,
      /clientNotes: estimate\.clientNotes,|\{estimate\.clientNotes\}/,
      `${file} still renders the raw clientNotes column`,
    );
  }
});

test("no client-facing surface reads the raw title column", () => {
  const surfaces: Array<[string, RegExp]> = [
    ["app/estimate/[token]/page.tsx", /title: estimate\.title,/],
    ["app/api/estimates/public/[token]/route.ts", /title: estimate\.title,/],
    [
      "app/estimate/options/[token]/page.tsx",
      /data\.estimate\?\.title \?\? "(?:estimate|Unavailable)"/,
    ],
    ["lib/estimate-print.tsx", /stripScenarioLabel\(estimate\.title\)/],
  ];
  for (const [file, raw] of surfaces) {
    const source = readFileSync(file, "utf8");
    assert.match(
      source,
      /toPublicEstimateTitle/,
      `${file} shows a client the estimate title and must normalize it`,
    );
    assert.doesNotMatch(
      source,
      raw,
      `${file} still reads the raw title column somewhere`,
    );
  }
});
