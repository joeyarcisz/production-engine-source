import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * A logged weather event could not be corrected.
 *
 * WeatherEventForm logs one during the shoot day and nothing could touch it
 * afterwards, while PATCH and DELETE /api/shoot/weather-events/[id] sat there
 * with no caller. These get typed on set, often on a phone between setups, and
 * they land on the DPR the client reads and in the wrap packet. A condition
 * typed wrong, an event logged against the wrong DPR, or "call time changed"
 * ticked by accident was permanent.
 */

const ACTIONS = readFileSync(
  "components/admin/shoot/WeatherEventActions.tsx",
  "utf8",
);
const PAGE = readFileSync(
  "app/app/production/projects/[id]/shoot/dprs/[dprId]/page.tsx",
  "utf8",
);
const ROUTE = readFileSync("app/api/shoot/weather-events/[id]/route.ts", "utf8");

test("both writers now have a front door", () => {
  assert.match(ROUTE, /export const PATCH\b|export async function PATCH\b/);
  assert.match(ROUTE, /export const DELETE\b|export async function DELETE\b/);
  assert.match(ACTIONS, /method: "PATCH"/);
  assert.match(ACTIONS, /method: "DELETE"/);
  assert.match(ACTIONS, /`\/api\/shoot\/weather-events\/\$\{eventId\}`/);
  assert.match(PAGE, /<WeatherEventActions/);
});

test("every field the log captures can be corrected", () => {
  // Logging a condition you cannot fix, or a call-time flag you cannot untick,
  // is the half of the defect that reaches the client.
  for (const field of ["condition", "impact", "callChanged"]) {
    assert.match(ACTIONS, new RegExp(`${field}:`), `${field} should be editable`);
  }
});

test("the wrapped-DPR lock matches the create form on the same page", () => {
  // WeatherEventForm takes disabled={isWrapped}. The routes do not enforce
  // that lock, so this mirrors the existing behaviour rather than inventing a
  // stricter one; if the routes ever start enforcing it, this can tighten.
  // A closed job locks both too (`readOnly`), and its routes do refuse that.
  assert.match(PAGE, /<WeatherEventForm[\s\S]{0,200}disabled=\{isWrapped \|\| readOnly\}/);
  assert.match(PAGE, /<WeatherEventActions[\s\S]{0,240}disabled=\{isWrapped \|\| readOnly\}/);
  assert.match(ACTIONS, /if \(disabled\) return null/);
});

test("removal is confirmed and says where the row disappears from", () => {
  assert.match(ACTIONS, /useConfirmDialog/);
  assert.match(ACTIONS, /wrap packet/);
});

test("failures are reported, not swallowed", () => {
  assert.match(ACTIONS, /failure\.error \?\?/);
  assert.match(ACTIONS, /role="alert"/);
});
