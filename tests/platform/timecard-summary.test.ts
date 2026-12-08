import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeLabor } from "../../lib/timecard-summary";

const card = (id: string, name: string, approved: boolean, st: number, ot: number, dt: number, cents: number) => ({
  projectCrewId: id,
  projectCrew: { name, role: "Crew" },
  straightTenths: st,
  overtimeTenths: ot,
  doubleTimeTenths: dt,
  totalCents: cents,
  approvedAt: approved ? "2026-10-02T00:00:00Z" : null,
});

test("sums approved days per person and keeps unapproved days out of the money", () => {
  const { rows, totals } = summarizeLabor([
    card("r", "Rosa", true, 100, 20, 0, 130500),
    card("r", "Rosa", true, 100, 20, 5, 140000),
    card("r", "Rosa", false, 100, 0, 0, 85000),
    card("s", "Sam", true, 100, 0, 0, 60000),
  ]);
  assert.deepEqual(rows.map((r) => r.name), ["Rosa", "Sam"]);
  const rosa = rows[0];
  assert.equal(rosa.approvedDays, 2);
  assert.equal(rosa.pendingDays, 1);
  assert.equal(rosa.straightTenths, 200);
  assert.equal(rosa.overtimeTenths, 40);
  assert.equal(rosa.doubleTimeTenths, 5);
  assert.equal(rosa.approvedCents, 270500);
  assert.equal(totals.approvedCents, 330500);
  assert.equal(totals.approvedDays, 3);
  assert.equal(totals.pendingDays, 1);
});

test("a person with only unapproved days shows no pay", () => {
  const { rows, totals } = summarizeLabor([card("s", "Sam", false, 100, 0, 0, 60000)]);
  assert.equal(rows[0].approvedCents, 0);
  assert.equal(rows[0].pendingDays, 1);
  assert.equal(totals.approvedCents, 0);
});
