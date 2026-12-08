import { test } from "node:test";
import assert from "node:assert/strict";
import { extractBudgetRows, mapSectionToAicp } from "../../lib/budget-import-file";

// Movie Magic Budgeting / Showbiz Budgeting export numbered accounts
// ("2000 PRODUCTION STAFF", "2001 Unit Production Manager") instead of
// AICP's lettered sections ("A. PRE-PRODUCTION"). These tests cover that
// numbered path without touching the lettered behavior.

test("a Movie Magic-style numbered-account sheet imports rows with mapped AICP codes, stripped descriptions, and skipped totals", () => {
  const grid: (string | number | null)[][] = [
    ["2000 PRODUCTION STAFF"],
    ["2001-01 Unit Production Manager", 1500, 10, 15000],
    ["Total 2000"],
    ["2200 - Set Dressing"],
    ["2201 Set Dresser", 800, 5, 4000],
    ["TOTAL SET DRESSING"],
    ["3300: Camera"],
    ["3301 Director of Photography", 2000, 5, 10000],
    ["Total 3300"],
    ["3800 Locations"],
    ["3801 Location Fees", 500, 3, 1500],
    ["Total Above-the-line"],
    ["5000 Bogus Category"],
    ["5001 Mystery Fee", 100, 1, 100],
  ];
  const result = extractBudgetRows(grid, null);
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows.length, 5);
  assert.deepEqual(
    result.rows.map((r) => [r.category, r.sectionLabel, r.description, r.sheetTotal, r.reconciles]),
    [
      ["B", "PRODUCTION STAFF", "Unit Production Manager", 15000, true],
      ["E", "Set Dressing", "Set Dresser", 4000, true],
      ["", "Camera", "Director of Photography", 10000, true],
      ["F", "Locations", "Location Fees", 1500, true],
      ["", "Bogus Category", "Mystery Fee", 100, true],
    ],
  );
  assert.equal(result.rows[4].needsReview, true);
  assert.equal(result.detectedSheetTotal, 15000 + 4000 + 10000 + 1500 + 100);
});

test("separator variants (space, dash, colon, dot) all parse the same account name", () => {
  const cases: [string, string][] = [
    ["2000 Production Staff", "Production Staff"],
    ["2000 - Production Staff", "Production Staff"],
    ["2000: Production Staff", "Production Staff"],
    ["2000. Production Staff", "Production Staff"],
  ];
  for (const [header, expectedLabel] of cases) {
    const result = extractBudgetRows(
      [[header], ["2001 Unit Production Manager", 1500, 10, 15000]],
      null,
    );
    assert.equal(result.rows.length, 1, `header "${header}"`);
    assert.equal(result.rows[0].sectionLabel, expectedLabel, `header "${header}"`);
    assert.equal(result.rows[0].category, "B", `header "${header}"`);
    assert.equal(result.rows[0].description, "Unit Production Manager", `header "${header}"`);
  }
});

test("a row with a number but no numeric rate/total is a header, not a line item", () => {
  const result = extractBudgetRows(
    [["2000 PRODUCTION STAFF"], ["2001 Unit Production Manager", 1500, 10, 15000]],
    null,
  );
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].sectionLabel, "PRODUCTION STAFF");
  assert.equal(result.rows[0].description, "Unit Production Manager");
});

test("an unmapped numbered account name yields needsReview", () => {
  const result = extractBudgetRows(
    [["5000 Bogus Category"], ["5001 Mystery Fee", 100, 1, 100]],
    null,
  );
  assert.equal(result.rows[0].category, "");
  assert.equal(result.rows[0].needsReview, true);
  assert.ok(result.rows[0].warnings.some((w) => w.includes("Bogus Category")));
});

test("lettered AICP sheets are unaffected by the numbered-account path", () => {
  const result = extractBudgetRows(
    [
      ["B. SHOOTING CREW"],
      ["Key grip", 700, 2, 1400],
      ["G. EQUIPMENT"],
      ["Lighting package", 1200, 3, 3600],
    ],
    null,
  );
  assert.deepEqual(
    result.rows.map((r) => [r.category, r.sectionLabel, r.description, r.sheetTotal]),
    [
      ["B", "SHOOTING CREW", "Key grip", 1400],
      ["G", "EQUIPMENT", "Lighting package", 3600],
    ],
  );
});

test("the film lab keyword matches the whole word LAB, never LABOR or COLLABORATORS", () => {
  assert.equal(mapSectionToAicp("Lab"), "H");
  assert.equal(mapSectionToAicp("Stock & Lab"), "H");
  assert.equal(mapSectionToAicp("Construction Labor"), "E");
  assert.equal(mapSectionToAicp("Set Construction Labor"), "E");
  assert.notEqual(mapSectionToAicp("Labor"), "H");
  assert.notEqual(mapSectionToAicp("Collaborators"), "H");
});

test("a department account that holds crew and gear decides nothing on its own", () => {
  for (const name of ["Camera", "Grip", "Electric", "Set Lighting", "Production Sound"]) {
    assert.equal(mapSectionToAicp(name), "", name);
  }
  assert.equal(mapSectionToAicp("Camera Package"), "G");
  assert.equal(mapSectionToAicp("Grip & Electric"), "G");
});
