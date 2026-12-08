import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("production book restores the donor Wrap workspace action", async () => {
  const source = await read(
    "app/app/production/projects/[id]/book/ProductionBookView.tsx",
  );
  assert.match(source, /open: \{ label: "Open Wrap", href: phaseHref\("wrap"\) \}/);
});

test("received W-9s propagate through crew and cast production records", async () => {
  const source = await read("lib/w9-requests.ts");
  // The delegate is `tx.` now, not `prisma.`: the projection moved inside the
  // claiming transaction so it cannot fire for an upload that lost the
  // compare-and-set (tests/platform/w9-upload-claim.integration.test.ts).
  // The guarantee under test is unchanged: both projections still run.
  assert.match(source, /\btx\.startworkPacket\.updateMany/);
  assert.match(source, /w9ReceivedAt: receivedAt/);
  assert.match(source, /\btx\.projectCast\.updateMany/);
  assert.match(source, /w9Status: W9Status\.RECEIVED/);
  assert.match(source, /\btx\.crewMember\.updateMany/);
});

test("DPR company moves load the linked donor location data", async () => {
  const source = await read(
    "app/app/production/projects/[id]/shoot/dprs/[dprId]/page.tsx",
  );
  assert.match(source, /fromLocation: \{ select: \{ id: true, name: true \} \}/);
  assert.match(source, /toLocation: \{ select: \{ id: true, name: true \} \}/);
  assert.match(source, /prisma\.projectLocation\.findMany/);
  assert.match(source, /fromLocationId: m\.fromLocationId/);
  assert.match(source, /toLocationId: m\.toLocationId/);
});

test("season rollups consume native production budget cents", async () => {
  const source = await read("app/api/production/seasons/[id]/route.ts");
  assert.match(source, /productionBudgets:/);
  assert.match(source, /lineGrandTotalCents\(line\)/);
  assert.match(source, /line\.actualCents/);
  assert.match(source, /budget: productionBudgets\[0\] \?\? null/);
  assert.doesNotMatch(source, /const budgetCents = null/);
  assert.doesNotMatch(source, /const actualsCents = null/);
});
