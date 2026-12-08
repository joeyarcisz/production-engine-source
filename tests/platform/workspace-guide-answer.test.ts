import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildOnboardingSnapshot,
  emptyStoredOnboardingProgress,
  type OnboardingSignals,
} from "../../lib/onboarding-contract";
import { GUIDANCE_TOPICS } from "../../lib/product-guidance";
import { decidePathAccess } from "../../lib/section-permissions";
import {
  answerLinks,
  buildGuideUserMessage,
  guideOnlyAnswer,
  rankGuidanceTopics,
  workspaceFacts,
} from "../../lib/workspace-guide-answer";

/**
 * "How do I...?" is answered from the product guide plus this workspace. The
 * model only writes prose; what it is shown, and every link the page draws,
 * comes from here, so these tests pin the parts that decide whether an answer
 * can be trusted: the right guide entries, facts the viewer is allowed to
 * see, and links that are the guide's own routes.
 */

const ids = (question: string) =>
  rankGuidanceTopics(question, GUIDANCE_TOPICS).map((topic): string => topic.id);

test("common first-run questions find their page in the top three", () => {
  const cases: [string, string][] = [
    ["How do I send an estimate to my client?", "estimates"],
    ["how do I make a call sheet", "callsheets_all"],
    ["where do I set my day rate", "estimator_rates"],
    ["how do I invoice the client after the shoot", "money_invoices"],
    ["how do I add crew to a project", "crew"],
    ["how do I import my clients", "import"],
    ["book a location permit", "locations"],
  ];
  for (const [question, expected] of cases) {
    assert.ok(ids(question).includes(expected), `${question} -> ${ids(question).join(", ")}`);
  }
});

test("a question of stopwords matches nothing rather than everything", () => {
  assert.deepEqual(ids("how do I do it?"), []);
  assert.match(guideOnlyAnswer([]), /no entry for that yet/);
});

function signals(overrides: Partial<OnboardingSignals> = {}): OnboardingSignals {
  return {
    workspaceConfigured: true,
    briefCount: 0,
    estimateCount: 3,
    acceptedEstimateCount: 0,
    personCount: 2,
    projectCount: 0,
    projectBudgetCount: 0,
    callSheetCount: 0,
    shootDayCount: 0,
    wrapPacketCount: 0,
    invoiceCount: 7,
    activeMemberCount: 1,
    rateEntryCount: 4,
    estimatorRateCardCount: 4,
    enabledIntegrationCount: 0,
    exampleProjectId: null,
    ...overrides,
  };
}

test("the model is told only what the viewer may already see", () => {
  const owner = workspaceFacts(
    buildOnboardingSnapshot(signals(), emptyStoredOnboardingProgress(), "OWNER"),
  ).join(" ");
  assert.match(owner, /7 client invoices/);
  assert.match(owner, /own rate card/);

  const producer = workspaceFacts(
    buildOnboardingSnapshot(
      signals(),
      emptyStoredOnboardingProgress(),
      "MEMBER",
      ["production"],
    ),
  ).join(" ");
  assert.doesNotMatch(producer, /invoice/);
  assert.doesNotMatch(producer, /estimate/i);
});

test("the prompt carries the question, the entries and the facts, in that order", () => {
  const topics = rankGuidanceTopics("how do I make a call sheet", GUIDANCE_TOPICS);
  const message = buildGuideUserMessage("how do I make a call sheet", topics, ["Fact one."]);
  assert.ok(message.indexOf("QUESTION:") < message.indexOf("GUIDE:"));
  assert.ok(message.indexOf("GUIDE:") < message.indexOf("WORKSPACE:"));
  assert.match(message, /Fact one\./);
});

test("every link is a guide entry's own route, never the model's", () => {
  const topics = rankGuidanceTopics("how do I make a call sheet", GUIDANCE_TOPICS);
  for (const link of answerLinks(topics)) {
    assert.ok(
      GUIDANCE_TOPICS.some((topic) => topic.match.includes(link.href) || topic.primaryAction.href === link.href),
      link.href,
    );
  }
  const route = readFileSync("app/api/app/guide/ask/route.ts", "utf8");
  assert.match(route, /links = answerLinks\(topics\)/);
  assert.doesNotMatch(route, /links:\s*result/);
  // The entries are filtered to pages the caller can open before ranking.
  assert.match(route, /decidePathAccess\(topic\.match\[0\] \?\? topic\.primaryAction\.href, authority\)\.allow/);
});

test("the ask route is gated, rate limited, and screened before the model runs", () => {
  const route = readFileSync("app/api/app/guide/ask/route.ts", "utf8");
  assert.match(route, /requireAdminUser\(\)/);
  assert.match(route, /rateLimitGuardForKey\(/);
  assert.ok(route.indexOf("gateRequestWithJev(") < route.indexOf("generateText("));
  assert.match(route, /source: "guide"/, "a failed model call still answers from the guide");
  assert.ok(decidePathAccess("/api/app/guide/ask", { role: "MEMBER", sections: [] }).allow);
});

test("the ask box is in the page and on the guide, never floating", () => {
  const box = readFileSync("components/onboarding/AskWorkspace.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(box, /\bfixed\b|\bz-\d|createPortal|Dialog|Modal/);
  assert.match(box, /From the guide/);
  assert.match(readFileSync("components/onboarding/OnboardingHub.tsx", "utf8"), /<AskWorkspace \/>/);
  assert.match(readFileSync("app/app/help/page.tsx", "utf8"), /<AskWorkspace \/>/);
});
