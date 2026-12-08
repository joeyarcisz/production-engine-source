import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildOnboardingSnapshot,
  emptyStoredOnboardingProgress,
  type OnboardingSignals,
} from "../../lib/onboarding-contract";

/**
 * The hub must not contradict itself about what an estimate is priced on.
 *
 * A brand-new workspace could read three separate true statements that do not
 * add up: the Estimate stage says paths are priced "off your rate catalog", the
 * setup list says "No rate carries an amount yet", and the dominant action
 * sends the producer to the estimator regardless. The estimator does say
 * plainly on arrival that it is falling back to market baselines, but by then
 * the producer has already committed to the click, and the page they came from
 * implied their own rates were in play.
 *
 * The stakes are why this is a test and not a copy tweak: the output is a
 * client-facing price. A producer who does not know the numbers came from
 * market baselines can send them out as a quote.
 */

function signals(overrides: Partial<OnboardingSignals> = {}): OnboardingSignals {
  return {
    workspaceConfigured: true,
    workspaceConfirmed: false,
    briefCount: 0,
    estimateCount: 0,
    acceptedEstimateCount: 0,
    personCount: 0,
    projectCount: 0,
    projectBudgetCount: 0,
    callSheetCount: 0,
    shootDayCount: 0,
    wrapPacketCount: 0,
    invoiceCount: 0,
    activeMemberCount: 1,
    rateEntryCount: 0,
    estimatorRateCardCount: 0,
    enabledIntegrationCount: 0,
    exampleProjectId: null,
    ...overrides,
  } as OnboardingSignals;
}

function snapshotFor(overrides: Partial<OnboardingSignals> = {}) {
  return buildOnboardingSnapshot(
    signals(overrides),
    emptyStoredOnboardingProgress(),
    "OWNER",
  );
}

test("an unpriced workspace exposes an explicit rate-source choice", () => {
  const snapshot = snapshotFor({
    homeMarket: "DFW",
    rateEntryCount: 0,
    estimatorRateCardCount: 0,
  });

  assert.deepEqual(snapshot.estimatorRateSource, {
    homeMarket: "DFW",
    source: null,
    choiceRequired: true,
  });
  assert.match(snapshot.nextAction.caveat ?? "", /choose|choice|use/i);
  assert.match(snapshot.nextAction.caveat ?? "", /rate card/i);
  assert.match(snapshot.nextAction.caveat ?? "", /DFW.*baseline|baseline.*DFW/i);
});

test("a recorded configured-market choice makes baseline generation explicit", () => {
  const snapshot = buildOnboardingSnapshot(
    signals({
      homeMarket: "ATL",
      rateEntryCount: 0,
      estimatorRateCardCount: 0,
    }),
    {
      ...emptyStoredOnboardingProgress(),
      completedSteps: ["market_baseline"],
    },
    "OWNER",
  );

  assert.deepEqual(snapshot.estimatorRateSource, {
    homeMarket: "ATL",
    source: "market_baseline",
    choiceRequired: false,
  });
});

test("a baseline marker without a configured market stays blocked", () => {
  const snapshot = buildOnboardingSnapshot(
    signals({
      homeMarket: "",
      rateEntryCount: 0,
      estimatorRateCardCount: 0,
    }),
    {
      ...emptyStoredOnboardingProgress(),
      completedSteps: ["market_baseline"],
    },
    "OWNER",
  );

  assert.deepEqual(snapshot.estimatorRateSource, {
    homeMarket: null,
    source: null,
    choiceRequired: true,
  });
  assert.doesNotMatch(snapshot.nextAction.caveat ?? "", /you chose/i);
});

test("a priced estimator card is authoritative without a baseline acknowledgement", () => {
  const snapshot = snapshotFor({
    homeMarket: "NYC",
    rateEntryCount: 4,
    estimatorRateCardCount: 4,
  });

  assert.deepEqual(snapshot.estimatorRateSource, {
    homeMarket: "NYC",
    source: "rate_card",
    choiceRequired: false,
  });
});

test("an unpriced catalog is disclosed before the estimator click, not after", () => {
  const snapshot = snapshotFor({ rateEntryCount: 0 });

  assert.equal(
    snapshot.nextAction.href,
    "/app/estimator",
    "precondition: a workspace with no estimates should be pointed at the estimator",
  );
  assert.ok(
    snapshot.nextAction.caveat,
    "The dominant action sends a producer to the estimator with an empty rate " +
      "catalog and says nothing about it. They will get numbers priced on " +
      "market baselines while the page told them estimates price off their own " +
      "rate catalog, and those numbers can reach a client as a quote.",
  );
  assert.match(
    snapshot.nextAction.caveat ?? "",
    /baseline/i,
    "the caveat must name what the estimate is actually priced on",
  );
});

test("a priced catalog carries no caveat, so the warning stays meaningful", () => {
  const snapshot = snapshotFor({ rateEntryCount: 4, estimatorRateCardCount: 4 });

  assert.equal(
    snapshot.nextAction.caveat,
    null,
    "A caveat shown when there is nothing to warn about trains producers to " +
      "skip it, which costs the one case that matters.",
  );
});

/**
 * The state this file originally missed, and the likeliest one to reach a real
 * workspace.
 *
 * The setup step below the map says "Verify the rate catalog" and links to
 * /app/estimates/catalog, which writes CatalogItem. The estimator's prompt
 * renders the priced rows of one RateCard. So an owner who does exactly what
 * they were told raises rateEntryCount, leaves the card empty, and the first
 * version of this caveat went silent on the grounds that the workspace had
 * rates. It did. The model did not get them.
 *
 * The wording matters as much as the trigger: telling this producer that no
 * rate carries an amount yet is false, and being told to do a thing you just
 * did is how a warning gets classified as noise.
 */
test("a priced catalog the estimator cannot read still warns, in its own words", () => {
  const snapshot = snapshotFor({ rateEntryCount: 7, estimatorRateCardCount: 0 });

  assert.equal(snapshot.nextAction.href, "/app/estimator");
  assert.ok(
    snapshot.nextAction.caveat,
    "The producer priced their catalog, the estimator reads a different " +
      "table, and the totals are still market baselines. Saying nothing here " +
      "is how a baseline number reaches a client as a quote.",
  );
  assert.doesNotMatch(
    snapshot.nextAction.caveat ?? "",
    /carries an amount yet/,
    "this workspace HAS priced rates, so the empty-catalog wording is a lie " +
      "and reads as an accusation of work not done",
  );
  assert.match(
    snapshot.nextAction.caveat ?? "",
    /does not read/,
    "the caveat has to name the actual problem: the rates exist and the " +
      "estimator is not reading them",
  );
});

test("the caveat follows the estimator's card, not the workspace total", () => {
  // The inverse of the case above, and the reason estimatorRateCardCount is a
  // separate signal rather than a second reading of the same number: what the
  // model was handed is the only thing that decides whether a price is the
  // company's own.
  const workspaceLooksEmpty = snapshotFor({
    rateEntryCount: 0,
    estimatorRateCardCount: 3,
  });

  assert.equal(
    workspaceLooksEmpty.nextAction.caveat,
    null,
    "the estimator has three of this company's rates, so there is nothing to " +
      "disclose no matter what the workspace-wide count says",
  );
});

test("the caveat is scoped to actions that price money", () => {
  // Far enough along that the dominant action is pre-pro, with the rate
  // catalog still empty. Pre-pro does not price anything, so mentioning rates
  // there would be noise attached to an unrelated decision.
  const snapshot = snapshotFor({
    rateEntryCount: 0,
    estimateCount: 2,
    acceptedEstimateCount: 1,
    projectCount: 1,
    callSheetCount: 0,
  });

  assert.notEqual(
    snapshot.nextAction.href,
    "/app/estimator",
    "precondition: this workspace should be past the estimator step",
  );
  assert.equal(
    snapshot.nextAction.caveat,
    null,
    `the ${snapshot.nextAction.stageId} action does not price anything, so it ` +
      `must not carry a rate-catalog warning`,
  );
});

test("the authenticated estimator gates one captured rate snapshot and returns a choice conflict", () => {
  const route = readFileSync(
    "app/api/app/estimates/ai/route.ts",
    "utf8",
  );

  const capture = route.indexOf(
    "const rateSnapshot = await readTenantEstimatorPromptSnapshot()",
  );
  const authorize = route.indexOf(
    "await assertEstimatorRateSourceChoice(rateSnapshot)",
  );
  const render = route.indexOf(
    "buildTenantEstimatorSystemPromptFromSnapshot(rateSnapshot)",
  );

  assert.ok(capture >= 0, "the route must capture the tenant rate inputs once");
  assert.ok(
    authorize > capture,
    "the captured snapshot must be authorized inside the active tenant scope",
  );
  assert.ok(
    render > authorize,
    "the exact authorized snapshot must be the one rendered into the model prompt",
  );
  assert.match(route, /error instanceof RateSourceChoiceRequiredError/);
  assert.match(
    route,
    /RateSourceChoiceRequiredError[\s\S]{0,400}status:\s*409/,
    "a missing explicit rate source must be a recoverable 409, never a 500",
  );
});
