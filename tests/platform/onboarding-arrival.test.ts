/**
 * A new tenant is told what was just created in their name.
 *
 * WHAT WAS WRONG. Confirming the signup email created a company, started a
 * 14-day trial, and seeded a complete fictional job into the workspace, all in
 * one transaction. The first screen then rendered "Getting Started" followed
 * immediately by "Do this next / Price a real job". Nothing anywhere said the
 * workspace existed, that it was a trial, that a stranger's finished job was
 * sitting in Contacts and Money, or that a document prefix nobody chose was
 * about to print on client paperwork.
 *
 * WHAT IS PINNED HERE. The four facts, and the retirement. The arrival is
 * `snapshot.arrival`, which is null the moment the workspace stops being new,
 * so there is no dismiss control to build, to store, or to get wrong. Both
 * halves are tested against the real snapshot and the real rendered markup
 * rather than against the source text, because "the block renders" and "the
 * block is in the file" are different claims and only one of them is the bug.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, test } from "node:test";

import { OnboardingHub } from "../../components/onboarding/OnboardingHub";
import { startJobRows } from "../../components/onboarding/StartJobSheet";
import {
  ONBOARDING_VERSION,
  buildOnboardingSnapshot,
  type OnboardingSignals,
  type StoredOnboardingProgress,
} from "../../lib/onboarding-contract";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * A workspace four seconds old: signup has written the tenant, the config and
 * the guided example, and the producer has done nothing at all.
 */
const NEW_WORKSPACE: OnboardingSignals = {
  workspaceConfigured: true,
  briefCount: 0,
  estimateCount: 0,
  acceptedEstimateCount: 0,
  personCount: 0,
  projectCount: 0,
  callSheetCount: 0,
  shootDayCount: 0,
  wrapPacketCount: 0,
  invoiceCount: 0,
  projectBudgetCount: 0,
  activeMemberCount: 1,
  rateEntryCount: 0,
  estimatorRateCardCount: 0,
  enabledIntegrationCount: 0,
  exampleProjectId: "pe-example-project",
  companyName: "Halyard Pictures",
  documentNumberPrefix: "HALY",
  tenantStatus: "TRIALING",
  // Midday UTC, so the formatted day cannot flip on a zone shift either way.
  trialEndsAt: "2026-08-15T12:00:00.000Z",
};

const FRESH: StoredOnboardingProgress = {
  version: ONBOARDING_VERSION,
  completedSteps: [],
  dismissedAt: null,
};

const DISMISSED: StoredOnboardingProgress = {
  ...FRESH,
  dismissedAt: "2026-08-01T09:00:00.000Z",
};

function snapshotFor(
  overrides: Partial<OnboardingSignals> = {},
  progress: StoredOnboardingProgress = FRESH,
) {
  return buildOnboardingSnapshot(
    { ...NEW_WORKSPACE, ...overrides },
    progress,
    "OWNER",
  );
}

function render(
  overrides: Partial<OnboardingSignals> = {},
  progress: StoredOnboardingProgress = FRESH,
): string {
  return renderToStaticMarkup(
    createElement(OnboardingHub, {
      initialSnapshot: snapshotFor(overrides, progress),
    }),
  );
}

/**
 * The direct-project route used to be a link under the dominant action. While
 * that action is the first job, it is a row in StartJobSheet instead, and a
 * closed sheet renders nothing, so the rows are read from the function the
 * sheet draws.
 */
test("direct project alternative is offered only from the permitted snapshot action", () => {
  const hrefs = (overrides: Partial<OnboardingSignals>) =>
    startJobRows(snapshotFor(overrides, FRESH)).map((row) => row.href);

  assert.ok(hrefs({ workspaceWritable: true }).includes("/app/production/projects/new"));
  for (const workspaceWritable of [false, undefined]) {
    assert.ok(!hrefs({ workspaceWritable }).includes("/app/production/projects/new"));
    assert.doesNotMatch(render({ workspaceWritable }), /href="\/app\/production\/projects\/new"/);
  }
});

test("a new workspace gets one way to start, not a button and a link", () => {
  const markup = render({ workspaceWritable: true });
  assert.match(markup, />Start a job</);
  assert.doesNotMatch(markup, /Start a project directly/);
  assert.doesNotMatch(markup, /Set up estimator rates/);
});

/**
 * Just the arrival, sliced out of the page above the dominant action.
 *
 * It asserts both edges rather than slicing blind. A missing block yields
 * indexOf -1, and a slice from -1 is an empty string that quietly satisfies
 * every "the arrival does not contain X" assertion below.
 */
function arrivalBlockOf(markup: string): string {
  const start = markup.indexOf('id="arrival-heading"');
  const end = markup.indexOf("Do this next");

  assert.ok(start >= 0, "there is no arrival block on the page");
  assert.ok(end > start, "the arrival is not above the dominant action");
  return markup.slice(start, end);
}

describe("the arrival is the first thing a new workspace says", () => {
  /**
   * THE ARRIVAL SENTENCE IS BUILT FROM QUOTED STRINGS, NOT BARE JSX TEXT.
   *
   * WHAT WENT WRONG. The arrival shipped and rendered as "North Bay Film Cois
   * set up" on a real trialing workspace. The company name and the sentence
   * after it are two children of one <p>. Written as bare JSX text the leading
   * space is dropped, and the browser gets two adjacent text nodes with a
   * comment marker where the space should be.
   *
   * WHY THIS IS A SOURCE CHECK AND NOT A RENDER CHECK, WHICH MATTERS MORE THAN
   * THE BUG. A render assertion CANNOT catch this, and that was verified rather
   * than assumed: reverting the fix and re-running a `renderToStaticMarkup`
   * assertion still passes, while the dev server's own HTML goes from
   * "Co<!-- --> is set up" to "Co<!-- -->is set up" across the same two states.
   * The tests compile JSX with tsx/esbuild and Next compiles it with SWC, and
   * the two transforms disagree about whitespace between an expression
   * container and the text after it on the same line. So every render-based
   * test in this file is blind to this entire class of defect, and the only
   * assertion that holds is one on the shape of the source.
   *
   * The invariant: inside the arrival paragraph, every literal segment is a
   * quoted string. Three of the four already were, which is exactly why only
   * the fourth broke.
   */
  test("the arrival paragraph carries no bare JSX text", () => {
    const source = readFileSync(
      path.join(ROOT, "components/onboarding/OnboardingHub.tsx"),
      "utf8",
    );
    const start = source.indexOf('id="arrival-heading"');
    assert.ok(start >= 0, "the arrival block is gone from the component");
    const end = source.indexOf("</section>", start);
    assert.ok(end > start, "the arrival block is not closed");

    const block = source.slice(start, end);
    const offenders: string[] = [];
    for (const line of block.split("\n")) {
      // A line holding an expression container followed by prose on the same
      // line is the shape that loses its space under SWC.
      const match = line.match(/\}\s+[A-Za-z&][^{}"]*$/);
      if (match) offenders.push(line.trim());
    }

    assert.deepEqual(
      offenders,
      [],
      "These lines put bare text directly after an expression, which drops the " +
        `space between them in the browser:\n  ${offenders.join("\n  ")}\n` +
        'Write the text as a quoted string instead, e.g. {" is set up..."}.',
    );
  });

  test("it names the workspace, the trial, the fiction, and the prefix", () => {
    const markup = render();

    assert.match(markup, /Halyard Pictures/, "the workspace is not named");
    assert.match(
      markup,
      /Aug 15, 2026/,
      "the trial is claimed with no day attached to it",
    );
    assert.match(
      markup,
      /trial/i,
      "a 14-day trial started in this person's name and went unmentioned",
    );
    assert.match(
      markup,
      /HALY/,
      "the derived document prefix prints on client paperwork unannounced",
    );
    assert.match(
      markup,
      /href="\/app\/system\/workspace"/,
      "the prefix is named with no way to change it",
    );
  });

  test("the fiction is flagged before a producer walks into it", () => {
    const arrival = arrivalBlockOf(render());

    assert.match(
      arrival,
      /none of it is real|is not real|fiction/i,
      "a stranger's finished job sits in Contacts and Money with no warning",
    );
  });

  test("it sits above the dominant action and does not replace it", () => {
    const markup = render();
    const named = markup.indexOf("Halyard Pictures");
    const action = markup.indexOf("Do this next");

    assert.ok(named >= 0, "the workspace is never named on the page at all");
    assert.ok(action >= 0, "the dominant action is gone");
    assert.ok(
      named < action,
      "the arrival must come before the dominant action, not after it",
    );
    assert.match(markup, /Price a real job/);
  });

  test("it carries no control, because it retires itself", () => {
    assert.doesNotMatch(
      arrivalBlockOf(render()),
      /<button/,
      "a block that stops appearing on its own needs nothing to dismiss it",
    );
  });
});

describe("the arrival retires itself", () => {
  test("a workspace that has priced a job never sees it again", () => {
    const snapshot = snapshotFor({ estimateCount: 1 });
    assert.equal(snapshot.activated, true);
    assert.equal(
      snapshot.arrival,
      null,
      "the arrival outlived the workspace being new",
    );

    const markup = render({ estimateCount: 1 });
    assert.doesNotMatch(markup, /Halyard Pictures/);
    assert.doesNotMatch(markup, /HALY/);
  });

  test("a dismissed hub does not re-introduce the workspace", () => {
    const snapshot = snapshotFor({}, DISMISSED);
    assert.equal(snapshot.dismissed, true);
    assert.equal(snapshot.arrival, null);

    assert.doesNotMatch(render({}, DISMISSED), /Halyard Pictures/);
  });
});

describe("the arrival states only what the record supports", () => {
  test("a workspace that is not on a trial is not told it is", () => {
    const snapshot = snapshotFor({
      tenantStatus: "ACTIVE",
      trialEndsAt: null,
    });

    assert.equal(snapshot.arrival?.trialing, false);
    assert.equal(snapshot.arrival?.trialEndsOn, null);
    assert.doesNotMatch(
      render({ tenantStatus: "ACTIVE", trialEndsAt: null }),
      /You are on a trial/,
    );
  });

  test("a paid workspace carrying a stale trial date is still not on a trial", () => {
    // Status decides, not the date. Telling a paying customer they are on a
    // trial is a billing claim the product cannot support.
    const snapshot = snapshotFor({
      tenantStatus: "ACTIVE",
      trialEndsAt: "2026-01-01T12:00:00.000Z",
    });

    assert.equal(snapshot.arrival?.trialing, false);
    assert.equal(snapshot.arrival?.trialEndsOn, null);
  });

  test("a trial with no recorded end date says so instead of inventing one", () => {
    const snapshot = snapshotFor({ trialEndsAt: null });

    assert.equal(snapshot.arrival?.trialing, true);
    assert.equal(snapshot.arrival?.trialEndsOn, null);
    assert.match(render({ trialEndsAt: null }), /no end date is recorded/i);
  });

  test("a workspace with no company name is not greeted by an empty one", () => {
    assert.equal(snapshotFor({ companyName: "   " }).arrival, null);
    assert.equal(snapshotFor({ companyName: undefined }).arrival, null);
  });

  test("callers that know nothing about the tenant get no arrival at all", () => {
    // The three existing suites build signals by hand to assert things about
    // the pipeline map. None of them may start inventing a company.
    const snapshot = buildOnboardingSnapshot(
      {
        ...NEW_WORKSPACE,
        companyName: undefined,
        documentNumberPrefix: undefined,
        tenantStatus: undefined,
        trialEndsAt: undefined,
      },
      FRESH,
      "OWNER",
    );

    assert.equal(snapshot.arrival, null);
  });
});
