import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  canTransitionPayrollCloseout,
  canTransitionVendorCloseout,
} from "@/lib/wrap-status";

/**
 * Three wrap records were frozen at whatever they were created as.
 *
 * Each had a create form, a status chip, and a fully written PATCH route with
 * no caller anywhere in the product:
 *
 *  - PayrollCloseout. The closeouts page printed "State transitions run open
 *    to timecards_final to payroll_issued to closed" beside a card with no
 *    control on it. Every payroll closeout ever created still read open.
 *  - VendorCloseout. Same, plus its final-invoice and expected-vs-actual
 *    figures were fixed at whatever was typed when the closeout was opened,
 *    before the vendor's real bill arrived. POST .../reopen, the endpoint that
 *    exists because a late vendor invoice is normal, had no caller either.
 *  - CollectionNote. This one is money reporting: `compileAgingSnapshot` sums
 *    `amountOutstandingCents` across every note that is not paid or written
 *    off, so with no way to move a note, "Outstanding" on the wrap collections
 *    page could only ever go up. A client who paid still showed as owing.
 */

const PAYROLL = readFileSync(
  "components/admin/wrap/PayrollCloseoutActions.tsx",
  "utf8",
);
const VENDOR = readFileSync(
  "components/admin/wrap/VendorCloseoutActions.tsx",
  "utf8",
);
const COLLECTION = readFileSync(
  "components/admin/wrap/CollectionNoteActions.tsx",
  "utf8",
);

test("each control is rendered by the page that shows the record", () => {
  const closeouts = readFileSync(
    "app/app/production/projects/[id]/wrap/closeouts/page.tsx",
    "utf8",
  );
  assert.match(closeouts, /<PayrollCloseoutActions/);
  assert.match(closeouts, /<VendorCloseoutActions/);

  const collections = readFileSync(
    "app/app/production/projects/[id]/wrap/collections/page.tsx",
    "utf8",
  );
  assert.match(collections, /<CollectionNoteActions/);
});

test("the closeout controls offer only what the state machine allows", () => {
  // A button the route answers with a 409 is worse than no button.
  assert.match(PAYROLL, /canTransitionPayrollCloseout\(state, to\)/);
  assert.match(VENDOR, /canTransitionVendorCloseout\(state, to\)/);
});

test("payroll is terminal at closed and the control knows it", () => {
  assert.equal(canTransitionPayrollCloseout("closed", "open"), false);
  assert.equal(canTransitionPayrollCloseout("payroll_issued", "closed"), true);
  // No legal move left means nothing renders, rather than dead buttons.
  assert.match(PAYROLL, /if \(next\.length === 0\) return null/);
});

test("a vendor closeout reopens through the endpoint that asks why", () => {
  // PATCH rejects state: "reopened" with a 400 pointing at /reopen, so the
  // control must not offer it as a plain transition.
  assert.match(VENDOR, /PATCHABLE_STATES: VendorCloseoutState\[\] = \["open", "reconciled", "closed"\]/);
  assert.equal(canTransitionVendorCloseout("closed", "reopened"), true);
  assert.match(VENDOR, /\/reopen`/);
  assert.match(VENDOR, /if \(!reason\.trim\(\)\)/);
  // Reopen is only reachable from the state the route accepts it from.
  assert.match(VENDOR, /state === "closed" && \(/);
});

test("a vendor closeout's numbers can be corrected after the real invoice", () => {
  assert.match(VENDOR, /finalInvoiceCents: finalCents/);
  assert.match(VENDOR, /expectedVsActualCents: varianceCents/);
  // Cents columns, dollar input: the repo's money-input contract.
  assert.match(VENDOR, /MONEY_INPUT_PROPS/);
  assert.match(VENDOR, /dollarsToCents/);
});

test("mark paid clears the balance in the same write that moves the stage", () => {
  // Aging sums the outstanding balance of every note that is not paid or
  // written off. Moving the stage without zeroing the balance would fix the
  // bucket counts and leave the total wrong.
  const markPaid = COLLECTION.slice(COLLECTION.indexOf('patch("paid"'));
  assert.match(markPaid, /stage: "paid"/);
  assert.match(markPaid, /amountOutstandingCents: 0/);
  assert.match(markPaid, /paidAt: todayIsoInBrowserZone\(\)/);
});

test("a settled note is not offered mark paid again", () => {
  assert.match(COLLECTION, /const settled = stage === "paid" \|\| stage === "written_off"/);
  assert.match(COLLECTION, /\{!settled && \(/);
});

test("aging still reads the column these controls write", () => {
  // If the snapshot ever stops summing amountOutstandingCents by stage, the
  // "mark paid zeroes the balance" rule above needs revisiting.
  const collections = readFileSync("lib/collections.ts", "utf8");
  assert.match(collections, /select: \{ stage: true, amountOutstandingCents: true \}/);
  assert.match(collections, /totalOutstandingCents \+= n\.amountOutstandingCents/);
});

test("failures are reported, not swallowed", () => {
  for (const [name, source] of [
    ["payroll", PAYROLL],
    ["vendor", VENDOR],
    ["collection", COLLECTION],
  ] as const) {
    assert.match(source, /failure\.error \?\?/, `${name} should surface the route's message`);
    assert.match(source, /role="alert"/, `${name} should announce the failure`);
  }
});
