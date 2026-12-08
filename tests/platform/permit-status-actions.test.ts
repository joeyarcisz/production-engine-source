import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * Moving a permit to approved.
 *
 * The defect: PermitForm creates a permit, and NOTHING anywhere could set
 * `submittedAt` or `approvedAt` afterwards. `PATCH /api/pre-pro/permits/[id]`
 * accepted both and had no caller in the product. A permit filed the normal
 * way (file it, then wait for the city) read "Pending" and "Not submitted"
 * forever, and the only workaround was to delete it and re-file with a
 * back-dated approval, except no delete control existed either.
 *
 * The badge was the small half. `permit.approvedAt` is read by the production
 * intelligence layer, so an un-approvable permit also meant a fire-marshal or
 * airspace blocker that never cleared and a phase gate that stayed shut.
 */

const COMPONENT = "components/admin/PermitStatusActions.tsx";
const PAGE = "app/app/production/projects/[id]/pre-pro/permits/page.tsx";

test("the permits page mounts the status control", () => {
  const page = readFileSync(PAGE, "utf8");
  assert.match(page, /<PermitStatusActions/);
  assert.match(
    page,
    /import PermitStatusActions from "@\/components\/admin\/PermitStatusActions"/,
  );
});

test("the control gets both dates the page renders", () => {
  const page = readFileSync(PAGE, "utf8");
  const call = page.slice(page.indexOf("<PermitStatusActions"));
  for (const prop of ["permitId=", "submittedAt=", "approvedAt="]) {
    assert.ok(call.slice(0, 600).includes(prop), `missing ${prop}`);
  }
});

test("it writes through the route that already existed", () => {
  const source = readFileSync(COMPONENT, "utf8");
  assert.match(source, /\/api\/pre-pro\/permits\/\$\{permitId\}/);
  assert.match(source, /method: "PATCH"/);
  assert.match(source, /method: "DELETE"/);
});

test("approving backfills a missing submitted date", () => {
  // Approved-but-never-submitted is a real sequence (a walk-in, or paperwork
  // caught up after the fact), and leaving submittedAt null would render
  // "Not submitted / Approved", which reads as impossible.
  const source = readFileSync(COMPONENT, "utf8");
  assert.match(source, /submittedAt \? \{\} : \{ submittedAt:/);
});

test("approval is reversible", () => {
  // A permit marked approved by mistake would otherwise be stuck, since the
  // fields are dates and there is no other writer.
  assert.match(readFileSync(COMPONENT, "utf8"), /approvedAt: null/);
});

test("removing a permit asks first and says what goes with it", () => {
  const source = readFileSync(COMPONENT, "utf8");
  assert.match(source, /useConfirmDialog/);
  assert.match(source, /requirement list goes with it/);
});

test("the control names the consequence of approving", () => {
  // The reason this button matters is not the badge; it is the gate. A
  // producer should not have to learn that by watching readiness change.
  const source = readFileSync(COMPONENT, "utf8");
  assert.match(source, /readiness list/);
  assert.match(source, /phase gate/);
});

test("permit approval still gates the intelligence layer", () => {
  // If these readers ever stop consulting approvedAt, the control above is
  // cosmetic and this test should be revisited rather than deleted.
  const blockers = readFileSync(
    "lib/production-intelligence/blockers/evaluate-project-blockers.ts",
    "utf8",
  );
  const gate = readFileSync(
    "lib/production-intelligence/phase-gates/evaluate-phase-gate.ts",
    "utf8",
  );
  assert.match(blockers, /permit\.approvedAt|permit\) => .*approvedAt/);
  assert.match(gate, /approvedAt/);
});

test("no em dash reaches the permit copy", () => {
  assert.doesNotMatch(readFileSync(COMPONENT, "utf8"), /\u2014/);
});
