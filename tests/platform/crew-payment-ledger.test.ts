import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { computeCostsSoFarCents } from "@/lib/project-financials";
import {
  countCrewDaysWorked,
  crewPaidAmountCents,
  hasRecordedRate,
} from "@/lib/crew-payment-cost";

/**
 * Marking a crew member paid is a cost, and Costs So Far reads the commitment
 * ledger. Until this shipped, the Wrap panel's Mark paid wrote
 * ProjectCrew.bookingStatus and nothing else, so a project could show three
 * crew recorded paid and report $0 spent.
 *
 * Fixing the writer surfaced the second half: paid was not in the headline
 * either. Every path that records money actually leaving reconciles the
 * ledger to stage=paid, and reconciling voids the other stages for that
 * source. So the old max(invoiced, committed) meant paying a vendor invoice
 * removed its cost from the headline, and a crew invoice, which only ever
 * gets a paid row, never entered it.
 */

test("a rate of zero is an answer and a missing rate is not", () => {
  assert.equal(hasRecordedRate({ dayRateCents: null, kitFeeCents: null }), false);
  assert.equal(hasRecordedRate({ dayRateCents: 0, kitFeeCents: null }), true);
  assert.equal(hasRecordedRate({ dayRateCents: null, kitFeeCents: 0 }), true);
  assert.equal(hasRecordedRate({ dayRateCents: 150000, kitFeeCents: null }), true);
});

test("the amount owed is day rate plus kit fee, in cents, with nulls read as zero", () => {
  assert.equal(crewPaidAmountCents({ dayRateCents: 150000, kitFeeCents: 25000 }), 175000);
  assert.equal(crewPaidAmountCents({ dayRateCents: 150000, kitFeeCents: null }), 150000);
  assert.equal(crewPaidAmountCents({ dayRateCents: null, kitFeeCents: null }), 0);
});

test("a multi-day shoot pays every day, not one", () => {
  // Three call sheets, three shoot dates: the budget plans three days and the
  // crew invoice bills three, so the ledger must record three.
  assert.equal(crewPaidAmountCents({ dayRateCents: 150000, kitFeeCents: 25000 }, 3), 525000);
  assert.equal(crewPaidAmountCents({ dayRateCents: 150000, kitFeeCents: 25000 }, 1), 175000);
});

test("days worked follow the crew invoice's rule: called sheets, else all sheets, else one", () => {
  const d = (iso: string) => new Date(iso);
  const sheets = [
    { shootDate: d("2026-10-01T12:00:00Z"), crewMemberIds: ["gaffer", "ac"] },
    { shootDate: d("2026-10-02T12:00:00Z"), crewMemberIds: ["gaffer"] },
    { shootDate: d("2026-10-03T12:00:00Z"), crewMemberIds: ["ac", null] },
    // Two sheets on one date (unit A and B) are still one day worked.
    { shootDate: d("2026-10-03T18:00:00Z"), crewMemberIds: ["ac"] },
  ];
  assert.equal(countCrewDaysWorked(sheets, "gaffer"), 2);
  assert.equal(countCrewDaysWorked(sheets, "ac"), 2);
  // Nobody called this person by name: the invoice assumes the whole shoot.
  assert.equal(countCrewDaysWorked(sheets, "grip"), 3);
  // An ad-hoc row with no directory link gets the same whole-shoot count.
  assert.equal(countCrewDaysWorked(sheets, null), 3);
  // No call sheets yet: one day, which is what the panel showed before.
  assert.equal(countCrewDaysWorked([], "gaffer"), 1);
});

test("the wrap panel's row total is the ledger's formula", () => {
  const panel = readFileSync("components/admin/wrap/CrewPaymentPanel.tsx", "utf8");
  assert.match(
    panel,
    /\(row\.daysWorked \?\? 1\) \* \(\(row\.dayRate \?\? 0\) \+ \(row\.kitFee \?\? 0\)\)/,
    "the panel must show the number the ledger will record",
  );
  const wrap = readFileSync("app/app/production/projects/[id]/wrap/page.tsx", "utf8");
  assert.match(wrap, /daysWorked: countCrewDaysWorked\(/, "the wrap page must feed the panel its day count");
});

test("paying something does not reduce what the project has spent", () => {
  // A vendor invoice for $600 that has been billed but not yet paid.
  const billed = computeCostsSoFarCents({
    committedCostCents: 0,
    invoicedCostCents: 60000,
    paidCostCents: 0,
  });
  // Same invoice after payment: reconcile voided the invoiced row and wrote
  // a paid row for the same money. The headline must not move.
  const settled = computeCostsSoFarCents({
    committedCostCents: 0,
    invoicedCostCents: 0,
    paidCostCents: 60000,
  });
  assert.equal(billed, 60000);
  assert.equal(settled, 60000, "paying a bill is not a refund");
});

test("a purchase order and the invoice billed against it count once", () => {
  // $1,000 committed on a PO, $600 of it invoiced so far. Adding these would
  // claim $1,600 of cost for $1,000 of commitment.
  assert.equal(
    computeCostsSoFarCents({
      committedCostCents: 100000,
      invoicedCostCents: 60000,
      paidCostCents: 0,
    }),
    100000,
  );
  // Fully invoiced and paid: actuals now exceed nothing and stand on their own.
  assert.equal(
    computeCostsSoFarCents({
      committedCostCents: 100000,
      invoicedCostCents: 40000,
      paidCostCents: 60000,
    }),
    100000,
  );
});

test("crew paid with no purchase order behind it still shows as cost", () => {
  assert.equal(
    computeCostsSoFarCents({
      committedCostCents: 0,
      invoicedCostCents: 0,
      paidCostCents: 175000,
    }),
    175000,
    "this read $0 before: a crew payment only ever produces a paid row",
  );
});

test("the money card does not compute a second cost total of its own", () => {
  const card = readFileSync("components/admin/ProjectMoneyCard.tsx", "utf8");
  assert.match(
    card,
    /const costsSoFarCents = f\.costsSoFarCents;/,
    "the card's own doc says do not invent a second calc",
  );
  assert.doesNotMatch(
    card,
    /Math\.max\(\s*f\.invoicedCostCents/,
    "recomputing here is how the headline and the ledger drifted apart",
  );
});

test("every path that can mark a crew row paid tells the ledger", () => {
  const writers = [
    "app/api/production/projects/[id]/crew/[crewId]/route.ts",
    "app/api/production/projects/[id]/crew/route.ts",
    "lib/project-assistant-tools.ts",
  ];
  for (const file of writers) {
    const source = readFileSync(file, "utf8");
    assert.match(
      source,
      /bookingStatus/,
      `${file} was in this list because it sets bookingStatus; if that is no longer true, drop it from the list`,
    );
    assert.match(
      source,
      /syncProjectCrewPaymentCost\(/,
      `${file} can record a crew member paid without the cost reaching the ledger`,
    );
  }
});

/**
 * sourceRelation() switches on LedgerSourceType to pick the typed foreign key
 * column. A value added to the enum with no case there falls through and
 * returns undefined, which writes a ledger row with a null FK and no error.
 * Adding project_crew is exactly when that happens, so the rule is worth
 * keeping past this change.
 */
test("every ledger source type has a foreign key case", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const enumBody = schema.match(/enum LedgerSourceType \{([^}]*)\}/)?.[1];
  assert.ok(enumBody, "LedgerSourceType is not in the schema");
  const values = enumBody
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("//"));
  assert.ok(values.includes("project_crew"), "the crew payment source is missing");

  const ledger = readFileSync("lib/commitment-ledger.ts", "utf8");
  const missing = values.filter((value) => !ledger.includes(`case "${value}":`));
  assert.deepEqual(missing, [], `sourceRelation has no case for: ${missing.join(", ")}`);
});
