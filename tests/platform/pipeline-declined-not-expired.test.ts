import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  deriveDealLifecycle,
  nextMoveFor,
  type DeriveBriefInput,
  type DeriveEstimate,
} from "../../lib/project-engine/lifecycle";

/**
 * A bid the client turned down used to read as one that ran out of time: a
 * struck-through total marked "Expired", the flag "Main estimate expired" and
 * the next move "the headline estimate has lapsed". The two call for different
 * follow-ups, so the Pipeline row and the brief now name a decline as one.
 */

const NOW = new Date("2026-09-25T12:00:00.000Z");

function estimate(status: string, overrides: Partial<DeriveEstimate> = {}): DeriveEstimate {
  return {
    estimateNumber: `EST-${status}`,
    status,
    validUntil: null,
    totalCents: 1_250_000,
    clientName: null,
    contactName: null,
    ...overrides,
  };
}

function brief(scenarios: DeriveBriefInput["scenarios"]): DeriveBriefInput {
  return {
    status: "priced",
    projectId: null,
    clientName: null,
    contactName: null,
    hasScopeSnapshot: true,
    scenarios,
    project: null,
  };
}

const codes = (deal: ReturnType<typeof deriveDealLifecycle>) => deal.flags.map((f) => f.code);

test("a declined bid with nothing else live reads as declined, not expired", () => {
  const deal = deriveDealLifecycle(
    brief([{ label: "B", totalCents: 1_250_000, estimate: estimate("DECLINED") }]),
    NOW,
  );
  assert.equal(deal.stage, "lost_expired");
  assert.equal(deal.headlineIsDeclined, true);
  assert.equal(deal.headlineIsExpired, false, "no struck-through Expired total");
  assert.deepEqual(codes(deal), ["declined-headline"]);
  assert.match(nextMoveFor(deal), /client declined/i);
  assert.doesNotMatch(nextMoveFor(deal), /lapsed/);
});

test("an expired bid keeps its expired wording", () => {
  const deal = deriveDealLifecycle(
    brief([
      {
        label: "B",
        totalCents: 1_250_000,
        estimate: estimate("SENT", { validUntil: new Date("2026-09-01T00:00:00.000Z") }),
      },
    ]),
    NOW,
  );
  assert.equal(deal.stage, "lost_expired");
  assert.equal(deal.headlineIsExpired, true);
  assert.equal(deal.headlineIsDeclined, false);
  assert.deepEqual(codes(deal), ["expired-headline"]);
  assert.match(nextMoveFor(deal), /lapsed/);
});

test("a declined recommended option with another live option says declined", () => {
  const deal = deriveDealLifecycle(
    brief([
      { label: "B", totalCents: 1_250_000, estimate: estimate("DECLINED") },
      { label: "A", totalCents: 900_000, estimate: estimate("SENT", { totalCents: 900_000 }) },
    ]),
    NOW,
  );
  assert.equal(deal.stage, "proposed");
  assert.equal(deal.headlineTotalCents, 900_000);
  assert.deepEqual(codes(deal), ["recommended-path-declined"]);
  assert.ok(!codes(deal).includes("expired-headline"));
});

test("the first-stage next move is in production words", () => {
  const deal = deriveDealLifecycle({ ...brief([]), hasScopeSnapshot: false }, NOW);
  assert.equal(deal.stage, "intake");
  assert.doesNotMatch(nextMoveFor(deal), /architecture/);
  assert.match(nextMoveFor(deal), /days, crew and gear/);
});

test("both screens that show the headline print Declined for a decline", () => {
  const table = readFileSync("app/app/project-engine/ProjectDraftsTable.tsx", "utf8");
  assert.match(table, /row\.headlineIsDeclined &&/);
  const workspace = readFileSync("components/admin/ProjectEngineWorkspace.tsx", "utf8");
  assert.match(workspace, /integrity\.headlineIsDeclined &&/);
  for (const page of ["app/app/project-engine/page.tsx", "app/app/project-engine/briefs/[id]/page.tsx"]) {
    assert.match(readFileSync(page, "utf8"), /headlineIsDeclined: derived\.headlineIsDeclined/, page);
  }
});
