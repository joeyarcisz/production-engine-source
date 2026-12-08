import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildOnboardingSnapshot,
  emptyStoredOnboardingProgress,
  type OnboardingFocus,
  type OnboardingSignals,
} from "../../lib/onboarding-contract";
import { shouldShowOn } from "../../components/onboarding/NextStepLine";

/**
 * The next step names the record that is waiting, not a count.
 *
 * "1 estimate is saved and none has been accepted" was true and gave a new
 * producer nothing to do. The step now opens the draft itself, names its
 * client and total, and says why a working producer would do it now. These
 * tests pin the order the records are offered in, that each one is gated by
 * what the viewer can open, and that the one-line version the shell carries
 * retires at the first real project.
 */

const NO_FOCUS: OnboardingFocus = {
  clientReply: null,
  draftToSend: null,
  awaitingAnswer: null,
  sheetlessProject: null,
  uninvoicedProject: null,
};

const DRAFT = {
  id: "est_draft",
  estimateNumber: "PE-2026-004",
  title: "Kitchen spot",
  clientName: "Acme",
  totalCents: 1_240_000,
  daysAgo: 2,
};

function signals(overrides: Partial<OnboardingSignals> = {}): OnboardingSignals {
  return {
    workspaceConfigured: true,
    briefCount: 0,
    estimateCount: 1,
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
  };
}

function snapshotFor(
  focus: Partial<OnboardingFocus>,
  overrides: Partial<OnboardingSignals> = {},
  role: "OWNER" | "MEMBER" = "OWNER",
  sections: string[] = [],
) {
  return buildOnboardingSnapshot(
    signals({ focus: { ...NO_FOCUS, ...focus }, ...overrides }),
    emptyStoredOnboardingProgress(),
    role,
    sections as never,
  );
}

test("a priced draft becomes 'Send it to the client', opening that estimate", () => {
  const { nextAction } = snapshotFor({ draftToSend: DRAFT });
  assert.equal(nextAction.headline, "Send PE-2026-004 to Acme");
  assert.equal(nextAction.href, "/app/estimates/est_draft");
  assert.match(nextAction.fact ?? "", /"Kitchen spot" for Acme, \$12,400\.00/);
  assert.match(nextAction.fact ?? "", /2 days ago/);
  assert.match(nextAction.lesson ?? "", /award/);
});

test("an Unassigned draft is told to pick its client first", () => {
  const { nextAction } = snapshotFor({
    draftToSend: { ...DRAFT, clientName: null },
  });
  assert.equal(nextAction.headline, "Send PE-2026-004");
  assert.match(nextAction.fact ?? "", /still Unassigned/);
});

test("an unread client answer outranks everything, including a draft", () => {
  const { nextAction } = snapshotFor({
    draftToSend: DRAFT,
    clientReply: { ...DRAFT, id: "est_reply", daysAgo: 0 },
  });
  assert.equal(nextAction.headline, "Acme answered PE-2026-004");
  assert.equal(nextAction.href, "/app/estimates/est_reply");
  assert.match(nextAction.fact ?? "", /today/);
});

test("with no records the counts still decide, and print no fact", () => {
  const { nextAction } = snapshotFor({}, { estimateCount: 0 });
  assert.equal(nextAction.headline, "Price a real job");
  assert.equal(nextAction.fact, null);
  assert.ok(nextAction.lesson, "every step on the map teaches why it is next");
});

test("a shoot inside three weeks with no call sheet names the date", () => {
  const { nextAction } = snapshotFor(
    {
      sheetlessProject: {
        id: "prj_1",
        name: "Acme Kitchen",
        startsOn: "Oct 3",
        daysUntil: 9,
      },
    },
    { projectCount: 1 },
  );
  assert.equal(nextAction.headline, "Build the call sheet for Acme Kitchen");
  assert.equal(nextAction.href, "/app/production/projects/prj_1?tab=callsheets");
  assert.equal(
    nextAction.fact,
    "Acme Kitchen shoots Oct 3, in 9 days, and has no call sheet yet.",
  );
});

test("a wrapped job with no invoice is offered only to a viewer who holds Money", () => {
  const uninvoicedProject = {
    id: "prj_2",
    name: "Beta Launch",
    startsOn: null,
    daysUntil: null,
  };
  const owner = snapshotFor({ uninvoicedProject }, { projectCount: 1 });
  assert.equal(owner.nextAction.headline, "Invoice Beta Launch");

  const producer = snapshotFor(
    { uninvoicedProject },
    { projectCount: 1 },
    "MEMBER",
    ["production"],
  );
  assert.notEqual(producer.nextAction.headline, "Invoice Beta Launch");
});

test("a member without Estimates is never shown an estimate by name", () => {
  const { nextAction } = snapshotFor(
    { draftToSend: DRAFT, clientReply: DRAFT },
    {},
    "MEMBER",
    ["production"],
  );
  assert.doesNotMatch(nextAction.headline, /PE-2026-004/);
});

test("the shell line retires at the first real project and when dismissed", () => {
  assert.equal(snapshotFor({ draftToSend: DRAFT }).journeyActive, true);
  assert.equal(
    snapshotFor({ draftToSend: DRAFT }, { projectCount: 1 }).journeyActive,
    false,
  );
  const dismissed = buildOnboardingSnapshot(
    signals({ focus: { ...NO_FOCUS, draftToSend: DRAFT } }),
    { ...emptyStoredOnboardingProgress(), dismissedAt: "2026-09-24T00:00:00.000Z" },
    "OWNER",
  );
  assert.equal(dismissed.journeyActive, false);
});

test("the line hides on Getting Started and on the page it points at", () => {
  assert.equal(shouldShowOn("/app/getting-started", "/app/estimates/x"), false);
  assert.equal(shouldShowOn("/app/estimates/x", "/app/estimates/x"), false);
  assert.equal(shouldShowOn("/app/people", "/app/estimates/x"), true);
});

test("the line sits in the page flow and never floats over work", () => {
  const source = readFileSync("components/onboarding/NextStepLine.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(source, /\bfixed\b|\bsticky\b|\bz-\d|createPortal|Dialog|Modal/);
  assert.doesNotMatch(source, /animate-(?:ping|pulse|bounce)/);

  const layout = readFileSync("app/app/layout.tsx", "utf8");
  assert.match(layout, /firstRunStep \? <NextStepLine initialAction=\{firstRunStep\} \/> : null/);
});
