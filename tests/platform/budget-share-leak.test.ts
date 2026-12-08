import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildSharedBudgetView } from "@/lib/budget-share-view";

/**
 * A producer sends the cost stack to a client-side collaborator. The cost
 * detail is fine to share, an AICP budget is normally circulated that way.
 * The workspace's profit position is not.
 *
 * Every sensitive value below is a distinctive number, so the assertion is on
 * the serialized output rather than on a list of key names. A field that
 * reaches the client under a different name, nested, or as part of a computed
 * total still carries its value, and that is what the reader would actually
 * see.
 */

const SECRET = {
  contractedBaseCents: 91_111_11,
  internalBudgetCents: 92_222_22,
  agencyFeeCents: 93_333_33,
  marginTargetBps: 94_444,
  agencyFeeBps: 95_555,
  unitRateCents: 96_666_66,
  markupBps: 9_777,
  actualCents: 98_888_88,
};

function budgetWithEverySensitiveField() {
  return {
    updatedAt: new Date("2026-08-11T00:00:00.000Z"),
    contingencyBps: 1000, // 10%
    insuranceBps: 200, // 2%
    productionFeeBps: 1500, // 15%
    // Deal fields, present on the row and never the reader's business.
    contractedBaseCents: SECRET.contractedBaseCents,
    internalBudgetCents: SECRET.internalBudgetCents,
    agencyFeeCents: SECRET.agencyFeeCents,
    agencyFeeBps: SECRET.agencyFeeBps,
    marginTargetBps: SECRET.marginTargetBps,
    billingTermsJson: { net: 45, deposit: "50% on signature" },
    notes: "internal: client will push back, hold at this number",
    lineItems: [
      {
        id: "line-1",
        category: "B",
        description: "Director of Photography",
        rateType: "DAY",
        unitRateCents: SECRET.unitRateCents,
        quantity: 1,
        days: 2,
        overtimeRateCents: 0,
        overtimeHours: 0,
        markupBps: SECRET.markupBps,
        sortOrder: 0,
        // Internal per-line fields.
        actualCents: SECRET.actualCents,
        notes: "he owes us a favour, do not repeat this number",
        sourceProjectCrewId: "crew-secret-1",
        taxable: true,
      },
    ],
  };
}

test("no internal number survives the projection", () => {
  const view = buildSharedBudgetView({
    projectTitle: "Live Brand Film",
    budget: budgetWithEverySensitiveField(),
  });
  const serialized = JSON.stringify(view);

  for (const [name, value] of Object.entries(SECRET)) {
    assert.ok(
      !serialized.includes(String(value)),
      `${name} (${value}) reached the client in: ${serialized}`,
    );
  }
});

test("no internal text survives the projection", () => {
  const serialized = JSON.stringify(
    buildSharedBudgetView({
      projectTitle: "Live Brand Film",
      budget: budgetWithEverySensitiveField(),
    }),
  );
  for (const secret of ["do not repeat", "push back", "crew-secret", "deposit"]) {
    assert.ok(
      !serialized.includes(secret),
      `internal text "${secret}" reached the client`,
    );
  }
});

test("no forbidden key survives, whatever it holds", () => {
  const serialized = JSON.stringify(
    buildSharedBudgetView({
      projectTitle: "Live Brand Film",
      budget: budgetWithEverySensitiveField(),
    }),
  );
  const forbidden = [
    "contractedBase",
    "internalBudget",
    "agencyFee",
    "marginTarget",
    "billingTerms",
    "unitRate",
    "markup",
    "actual",
    "variance",
    "burden",
    "loadedGrandTotal",
    "margin",
    "notes",
    "sourceProjectCrew",
    "estimated",
  ];
  for (const key of forbidden) {
    assert.ok(
      !serialized.includes(key),
      `"${key}" appears in the shared budget payload`,
    );
  }
});

test("the billed amount is what the client sees, markup included", () => {
  const view = buildSharedBudgetView({
    projectTitle: "Live Brand Film",
    budget: budgetWithEverySensitiveField(),
  });
  // 9,666,666 cents x 1 x 2 days = 19,333,332, plus 9,777 bps markup.
  const beforeMarkup = SECRET.unitRateCents * 2;
  const expected =
    beforeMarkup + Math.round((beforeMarkup * SECRET.markupBps) / 10_000);
  assert.equal(view.categories[0].lines[0].amountCents, expected);
  assert.equal(view.subtotalCents, expected);
  // The reader can divide by quantity x days and get an effective rate. That
  // rate includes markup, which is the point: it is what they are billed.
});

test("the stack is composed the way the producer's own summary composes it", () => {
  const view = buildSharedBudgetView({
    projectTitle: "Live Brand Film",
    budget: budgetWithEverySensitiveField(),
  });
  // Each percentage applies to the subtotal, not to a running total, matching
  // budgetSummary. Compounding here would show the client a different bottom
  // line than the producer sees.
  assert.equal(view.insuranceCents, Math.round(view.subtotalCents * 0.02));
  assert.equal(view.contingencyCents, Math.round(view.subtotalCents * 0.1));
  assert.equal(view.productionFeeCents, Math.round(view.subtotalCents * 0.15));
  assert.equal(
    view.totalCents,
    view.subtotalCents +
      view.insuranceCents +
      view.contingencyCents +
      view.productionFeeCents,
  );
});

test("empty AICP categories are dropped rather than rendered as $0 rows", () => {
  const view = buildSharedBudgetView({
    projectTitle: "Live Brand Film",
    budget: budgetWithEverySensitiveField(),
  });
  assert.equal(view.categories.length, 1);
  assert.equal(view.categories[0].code, "B");
});

test("the projection names its fields instead of spreading a row", () => {
  // Comments are stripped first: the file's own header quotes the budget
  // API's `{ ...row, rate: ... }` as the thing this must not do, and a naive
  // search finds that quotation and fails on it.
  const code = readFileSync("lib/budget-share-view.ts", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(
    code,
    /\.\.\.(item|line|budget|row)\b/,
    "a spread here carries whatever columns the row gains next",
  );
});

test("the public budget path is disallowed to crawlers", () => {
  const robots = readFileSync("app/robots.ts", "utf8");
  assert.match(robots, /"\/budget\/"/, "a token-gated page must not be indexed");
});
