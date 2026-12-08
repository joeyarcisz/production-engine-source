import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("app/app/financials/payroll/page.tsx", "utf8");

/**
 * Two tests stood here that pinned the page as it was BEFORE the workspace-count
 * fix, and would have reverted it:
 *
 *   - "crew pay keeps the donor twenty-row operating contract" required
 *     `take: 20,` and forbade `payrollCloseout.count(`, `openCloseoutCount` and
 *     `CLOSEOUT_WINDOW`. Those three are the fix. The page used to count the
 *     states present in its own twenty-row list, so a workspace carrying more
 *     than twenty open closeouts under-reported the work waiting on it.
 *     tests/platform/attention-alarms-read-the-workspace.test.ts owns that rule.
 *
 *   - The `"---"` unreadable-row fallback and `doesNotMatch(/noCrewPayHistory/)`.
 *     The page renders "Amount unreadable" instead of "---", and splits its empty
 *     states so a first-run workspace does not read the same as a finished one.
 *
 * The donor copy below is real parity and still holds, so it stays.
 */
test("crew pay uses the donor empty copy", () => {
  for (const text of [
    "No crew payments need attention right now.",
    "Nothing waiting to pay out.",
    "No jobs ready to pay out.",
    "No unpaid crew.",
  ]) {
    assert.match(
      source,
      new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );
  }
  assert.match(source, /const readyCloseouts = closeouts\.filter/);
  assert.match(source, /const issuedCloseouts = closeouts\.filter/);
});
