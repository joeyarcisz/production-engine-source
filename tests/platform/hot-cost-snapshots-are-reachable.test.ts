import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * Nothing could take a hot cost snapshot, and nothing could read one back.
 *
 * POST and GET /api/finance/[projectId]/hot-cost-snapshots were both written
 * and neither had a caller. A HotCostSnapshot freezes the whole EFC picture
 * (estimate, committed, actual, forecast, variance, and variance by
 * department) at a moment in time, computed by lib/efc.ts. The table was empty
 * on every tenant.
 *
 * Capture and history had to ship together. The hot-costs page already shows
 * what the overage is right now; the only thing a snapshot adds is the
 * comparison, so a capture button with no history would be a control whose
 * output nobody can see.
 */

const PANEL = readFileSync(
  "components/admin/shoot/HotCostSnapshots.tsx",
  "utf8",
);
const PAGE = readFileSync(
  "app/app/production/projects/[id]/shoot/hot-costs/page.tsx",
  "utf8",
);
const ROUTE = readFileSync(
  "app/api/finance/[projectId]/hot-cost-snapshots/route.ts",
  "utf8",
);

test("the capture route has a caller", () => {
  assert.match(ROUTE, /export const POST\b/);
  assert.match(PANEL, /method: "POST"/);
  assert.match(
    PANEL,
    /`\/api\/finance\/\$\{projectId\}\/hot-cost-snapshots`/,
  );
  assert.match(PAGE, /<HotCostSnapshots/);
});

test("captured snapshots are read back on the same page", () => {
  // A capture with nowhere to read it is a button whose output nobody sees.
  assert.match(PAGE, /prisma\.hotCostSnapshot\.findMany/);
  assert.match(PAGE, /snapshots=\{snapshots\}/);
});

test("the snapshot is computed server-side, not posted from the browser", () => {
  // computeEFC reads the budget, commitments and actuals. A client that sent
  // its own totals could snapshot numbers that were never true.
  assert.match(ROUTE, /const efc = await computeEFC\(projectId\)/);
  assert.match(ROUTE, /const CreateSchema = z\.object\(\{ notes: z\.string\(\)\.optional\(\) \}\)/);
  // Which means the request body carries notes and nothing else.
  const body = PANEL.slice(PANEL.indexOf("body: JSON.stringify"));
  assert.match(body, /\{ notes: notes\.trim\(\) \} : \{\}/);
});

test("variance reads as over or under, not as a bare number", () => {
  // Variance is what a producer opens this for. Positive is over budget.
  assert.match(PANEL, /row\.varianceTotalCents > 0/);
  assert.match(PANEL, /text-red-300/);
  assert.match(PANEL, /text-emerald-300/);
});

test("cents columns go through the cents formatter", () => {
  // HotCostSnapshot stores Int cents (the C2 seam). Feeding cents to a dollar
  // formatter is the repo's recorded money-display trap.
  assert.match(PANEL, /formatInvoiceCents\(row\.varianceTotalCents\)/);
  assert.doesNotMatch(PANEL, /Cents \/ 100/);
});

test("failures are reported, not swallowed", () => {
  assert.match(PANEL, /failure\.error \?\?/);
  assert.match(PANEL, /role="alert"/);
});

test("the cross-section call is declared, not smuggled", () => {
  // The hot-costs page is section `production`; /api/finance is `financials`.
  // Without a declared grant a member with only `production` opens the page
  // and gets a 403 from the button. The repo's own check:sections gate
  // caught this before it shipped.
  const permissions = readFileSync("lib/section-permissions.ts", "utf8");
  assert.match(permissions, /prefix: "\/api\/finance\/\*\/hot-cost-snapshots"/);
  const entry = permissions.slice(
    permissions.indexOf('prefix: "/api/finance/*/hot-cost-snapshots"'),
  ).slice(0, 700);
  assert.match(entry, /sections: \["production"\]/);
  assert.match(entry, /methods: \["GET", "POST"\]/);
  assert.match(entry, /reason:/);
});
