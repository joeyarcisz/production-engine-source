import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  COI_TRIGGER_KINDS,
  COI_TRIGGER_LABELS,
  coiTriggerLabel,
} from "@/lib/pre-pro/coi-triggers";

/**
 * Insurance requests were write-once.
 *
 * COIRequestForm created one and nothing could edit or withdraw it, while
 * PATCH and DELETE /api/pre-pro/coi-requests/[id] sat there with no caller.
 *
 * Two consequences, both in the readiness engine:
 *
 *  - `lib/production-intelligence/readiness/evaluate-project-readiness.ts`
 *    lists every request without a received certificate under `blocking`, so a
 *    request filed by mistake held insurance readiness down permanently and
 *    the only escape was recording a certificate that does not exist.
 *  - the same file clears the drone / pyro / firearms gaps only for a request
 *    whose `triggerKind` is exactly that string, so a drone shoot filed as
 *    "standard" read covered with the gap still open, uncorrectable.
 *
 * The PATCH route also took `triggerKind` as free text while POST enforced an
 * enum, so an edit could write a value no gap would ever match.
 */

const ROUTE = readFileSync("app/api/pre-pro/coi-requests/[id]/route.ts", "utf8");
const ACTIONS = readFileSync("components/admin/COIRequestActions.tsx", "utf8");
const PAGE = readFileSync(
  "app/app/production/projects/[id]/pre-pro/coi/page.tsx",
  "utf8",
);

test("the trigger values the readiness engine matches are all offered", () => {
  // These strings are compared literally in the readiness and dependency
  // evaluators. A trigger the engine looks for that the product cannot file is
  // a gap with no way to clear it.
  const readiness = readFileSync(
    "lib/production-intelligence/readiness/evaluate-project-readiness.ts",
    "utf8",
  );
  for (const kind of ["drone", "pyro", "firearms"]) {
    assert.match(readiness, new RegExp(`triggerKind === "${kind}"`));
    assert.ok(
      (COI_TRIGGER_KINDS as readonly string[]).includes(kind),
      `readiness looks for the ${kind} trigger, so it must be fileable`,
    );
  }
});

test("every trigger has a label", () => {
  for (const kind of COI_TRIGGER_KINDS) {
    assert.equal(typeof COI_TRIGGER_LABELS[kind], "string");
    assert.ok(COI_TRIGGER_LABELS[kind].length > 0);
  }
});

test("a stored value outside the list still reads as itself", () => {
  // Nothing in the database constrains this column, so rows written before the
  // list was enforced can hold anything. Showing an empty label would hide
  // exactly the value somebody needs to see to fix it.
  assert.equal(coiTriggerLabel("drone"), "Drone");
  assert.equal(coiTriggerLabel("legacy_kind"), "legacy kind");
});

test("one trigger list, not three copies", () => {
  for (const file of [
    "app/api/pre-pro/coi-requests/route.ts",
    "app/api/pre-pro/coi-requests/[id]/route.ts",
    "components/admin/COIRequestForm.tsx",
  ]) {
    assert.match(
      readFileSync(file, "utf8"),
      /@\/lib\/pre-pro\/coi-triggers/,
      `${file} should read the shared trigger list`,
    );
  }
});

test("the edit route constrains the trigger the same way the create route does", () => {
  assert.match(ROUTE, /triggerKind: z\.enum\(COI_TRIGGER_KINDS\)/);
});

test("withdrawing a request cannot destroy a certificate", () => {
  // COIRecord.insuranceRequestId is onDelete: Cascade, so deleting a request
  // with certificates on it deletes the proof of coverage too.
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  assert.match(
    schema,
    /insuranceRequest\s+InsuranceRequest\?\s+@relation\([^)]*onDelete: Cascade/,
    "if this relation stops cascading, the route's guard can be revisited",
  );
  assert.match(ROUTE, /_count: \{ select: \{ records: true \} \}/);
  assert.match(ROUTE, /status: 409/);
  // And the control is not offered in the case the route refuses.
  assert.match(ACTIONS, /recordCount === 0 && \(/);
});

test("the request row has a front door for both writers", () => {
  assert.match(ROUTE, /export const PATCH\b/);
  assert.match(ROUTE, /export const DELETE\b/);
  assert.match(ACTIONS, /method: "PATCH"/);
  assert.match(ACTIONS, /method: "DELETE"/);
  assert.match(ACTIONS, /`\/api\/pre-pro\/coi-requests\/\$\{requestId\}`/);
  assert.match(PAGE, /<COIRequestActions/);
  assert.match(PAGE, /recordCount=\{req\.records\.length\}/);
});

test("failures are reported, not swallowed", () => {
  // A 409 on withdraw is the case a producer most needs to read, so the
  // route's own message has to reach the screen.
  assert.match(ACTIONS, /failure\.error \?\?/);
  assert.match(ACTIONS, /role="alert"/);
});
