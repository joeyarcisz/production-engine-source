/**
 * A catalog rate must be refused before it ever reaches computeBillRate:
 *
 *   1. catalogRateError itself: money and per-mile rates above zero, percent
 *      rates keep their own rule, markup finite and never negative.
 *   2. Both catalog write routes (POST for create, PUT for update) must call
 *      catalogRateError, and the PUT route must call it BEFORE computeBillRate
 *      so a string or zero baseRate is refused with a 400 instead of turning
 *      into NaN and a 500.
 *   3. The catalog UI itself must refuse a zero rate before Save is pressable,
 *      using the same guard (added by the parent alongside this test).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { catalogRateError } from "../../lib/estimate-line-math";

test("catalogRateError refuses a zero or negative DAY rate", () => {
  assert.match(catalogRateError("DAY", 0) ?? "", /rate/i);
  assert.match(catalogRateError("DAY", -5) ?? "", /rate/i);
});

test("catalogRateError refuses a non-numeric or NaN DAY rate", () => {
  assert.match(catalogRateError("DAY", "abc") ?? "", /number/i);
  assert.match(catalogRateError("DAY", NaN) ?? "", /number/i);
});

test("catalogRateError accepts a real DAY rate", () => {
  assert.equal(catalogRateError("DAY", 650), null);
});

test("catalogRateError refuses a zero PER_MILE rate", () => {
  assert.match(catalogRateError("PER_MILE", 0) ?? "", /rate/i);
});

test("catalogRateError allows a zero PERCENT_OF_TOTAL rate", () => {
  assert.equal(catalogRateError("PERCENT_OF_TOTAL", 0), null);
});

test("catalogRateError refuses a negative markup and allows a zero markup", () => {
  assert.match(catalogRateError("DAY", 650, -1) ?? "", /markup/i);
  assert.equal(catalogRateError("DAY", 650, 0), null);
});

const postRoute = readFileSync("app/api/estimates/catalog/route.ts", "utf8");
const putRoute = readFileSync("app/api/estimates/catalog/[id]/route.ts", "utf8");

test("the create route calls catalogRateError", () => {
  assert.match(postRoute, /catalogRateError\(/, "POST route must call catalogRateError");
});

test("the update route calls catalogRateError before computeBillRate", () => {
  const guardIndex = putRoute.indexOf("catalogRateError(");
  const billRateIndex = putRoute.indexOf("computeBillRate(");
  assert.ok(guardIndex >= 0, "PUT route must call catalogRateError");
  assert.ok(billRateIndex >= 0, "PUT route must call computeBillRate");
  assert.ok(
    guardIndex < billRateIndex,
    "catalogRateError must run before computeBillRate, or a bad rate turns into a 500",
  );
});

test("the catalog page refuses a zero rate before Save", () => {
  const manager = readFileSync("app/app/estimates/catalog/CatalogManager.tsx", "utf8");
  assert.match(
    manager,
    /catalogRateError\(/,
    "CatalogManager must call catalogRateError before Save is pressable",
  );
});
