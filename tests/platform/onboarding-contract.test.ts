import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  ONBOARDING_VERSION,
  OnboardingMutationSchema,
  applyOnboardingMutation,
  buildOnboardingSnapshot,
  type OnboardingSignals,
  type OnboardingStageId,
  type StoredOnboardingProgress,
} from "../../lib/onboarding-contract";
import {
  GUIDANCE_TOPICS,
  resolveGuidanceTopic,
} from "../../lib/product-guidance";
import { APP_SECTION_KEYS } from "../../lib/section-permissions";

const EMPTY_SIGNALS: OnboardingSignals = {
  workspaceConfigured: false,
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
  exampleProjectId: null,
};

const EMPTY_PROGRESS: StoredOnboardingProgress = {
  version: ONBOARDING_VERSION,
  completedSteps: [],
  dismissedAt: null,
};

/** Every stage the map must draw, in the order a job travels. */
const EXPECTED_STAGES: OnboardingStageId[] = [
  "brief",
  "estimate",
  "project",
  "pre_pro",
  "shoot",
  "wrap",
  "money",
];

describe("direct project onboarding", () => {
  test("a visible project without estimates advances into production planning", () => {
    const snapshot = buildOnboardingSnapshot({ ...EMPTY_SIGNALS, projectCount: 1 }, EMPTY_PROGRESS, "OWNER");
    assert.equal(snapshot.nextAction.href, "/app/pre-pro");
    assert.equal(snapshot.nextAction.caveat, null);
    assert.equal(snapshot.activated, false, "estimate activation measurement stays unchanged");
  });

  test("empty writable workspace can start a project without implying a seeded budget", () => {
    const snapshot = buildOnboardingSnapshot({ ...EMPTY_SIGNALS, workspaceWritable: true }, EMPTY_PROGRESS, "OWNER");
    assert.equal(snapshot.nextAction.href, "/app/estimator");
    assert.equal(snapshot.directProjectAction?.href, "/app/production/projects/new");
    assert.doesNotMatch(snapshot.nextAction.reason, /all created out of an estimate|opens the rest of the sequence/);
    assert.match(snapshot.stages.find((stage) => stage.id === "project")?.entry?.rule ?? "", /start a project directly/i);
  });

  test("direct creation requires read, write and method-aware creation access", () => {
    for (const workspaceWritable of [false, undefined]) {
      assert.equal(buildOnboardingSnapshot({ ...EMPTY_SIGNALS, workspaceWritable }, EMPTY_PROGRESS, "OWNER").directProjectAction, null);
    }
    const noProduction = buildOnboardingSnapshot({ ...EMPTY_SIGNALS, workspaceWritable: true }, EMPTY_PROGRESS, "MEMBER", ["estimates"]);
    assert.equal(noProduction.directProjectAction, null);
    const productionOnly = buildOnboardingSnapshot({ ...EMPTY_SIGNALS, workspaceWritable: true }, EMPTY_PROGRESS, "MEMBER", ["production"]);
    assert.equal(productionOnly.directProjectAction?.href, "/app/production/projects/new");
    const hiddenProject = buildOnboardingSnapshot({ ...EMPTY_SIGNALS, projectCount: 1, workspaceWritable: true }, EMPTY_PROGRESS, "MEMBER", ["estimates"]);
    assert.equal(hiddenProject.nextAction.href, noProduction.nextAction.href, "hidden project counts cannot alter guidance");
    assert.equal(buildOnboardingSnapshot({ ...EMPTY_SIGNALS, projectCount: 1, workspaceWritable: true }, EMPTY_PROGRESS, "OWNER").directProjectAction, null);
  });
});

describe("pipeline map", () => {
  test("draws every stage in sequence, each with a real destination", () => {
    const snapshot = buildOnboardingSnapshot(
      EMPTY_SIGNALS,
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.deepEqual(
      snapshot.stages.map((stage) => stage.id),
      EXPECTED_STAGES,
    );
    for (const stage of snapshot.stages) {
      assert.ok(stage.name.trim(), stage.id);
      assert.ok(stage.holds.trim(), stage.id);
      assert.ok(stage.href.startsWith("/app/"), `${stage.id}: ${stage.href}`);
      assert.ok(stage.linkLabel.trim(), stage.id);
      assert.ok(stage.unit.one.trim() && stage.unit.many.trim(), stage.id);
    }
  });

  test("every stage carries this tenant's own count, and empty says so", () => {
    const populated = buildOnboardingSnapshot(
      {
        ...EMPTY_SIGNALS,
        briefCount: 4,
        estimateCount: 3,
        acceptedEstimateCount: 1,
        projectCount: 2,
        callSheetCount: 5,
        shootDayCount: 6,
        wrapPacketCount: 1,
        invoiceCount: 7,
      },
      EMPTY_PROGRESS,
      "OWNER",
    );

    const counted = new Map(
      populated.stages.map((stage) => [stage.id, stage.count]),
    );
    assert.deepEqual(
      Object.fromEntries(counted),
      {
        brief: 4,
        estimate: 3,
        project: 2,
        pre_pro: 5,
        shoot: 6,
        wrap: 1,
        money: 7,
      },
      "each stage reads the signal that actually backs it",
    );
    for (const stage of populated.stages) {
      assert.equal(stage.reached, true, stage.id);
    }

    const empty = buildOnboardingSnapshot(
      EMPTY_SIGNALS,
      EMPTY_PROGRESS,
      "OWNER",
    );
    for (const stage of empty.stages) {
      assert.equal(stage.count, 0, stage.id);
      assert.equal(stage.reached, false, stage.id);
    }
  });

  test("award is drawn as the edge into Project, never as a stage of its own", () => {
    const snapshot = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, estimateCount: 2, acceptedEstimateCount: 1 },
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.equal(
      snapshot.stages.some((stage) => (stage.id as string) === "award"),
      false,
      "there is no award route or award record, so there is no award box",
    );
    const project = snapshot.stages.find((stage) => stage.id === "project");
    assert.match(project?.entry?.rule ?? "", /accepting an estimate/i);
    assert.equal(project?.entry?.evidence, "1 estimate accepted");
  });

  test("a hand-made project is never reported as a seeded budget", () => {
    // Only the estimate-conversion path writes a ProjectBudget. Inferring the
    // budget from the project count claimed a number the workspace did not
    // hold, on the one stage of the map that is about money.
    const handMade = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, projectCount: 1, projectBudgetCount: 0 },
      EMPTY_PROGRESS,
      "OWNER",
    );
    const converted = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, projectCount: 1, projectBudgetCount: 1 },
      EMPTY_PROGRESS,
      "OWNER",
    );

    const money = (snapshot: ReturnType<typeof buildOnboardingSnapshot>) =>
      snapshot.stages.find((stage) => stage.id === "money")?.entry?.evidence;
    assert.equal(money(handMade), null);
    assert.equal(money(converted), "1 budget seeded");
  });

  test("the first stage has no entry rule and every later stage has one", () => {
    const snapshot = buildOnboardingSnapshot(
      EMPTY_SIGNALS,
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.equal(snapshot.stages[0]?.entry, null);
    for (const stage of snapshot.stages.slice(1)) {
      assert.ok(stage.entry?.rule.trim(), stage.id);
      assert.equal(stage.entry?.evidence, null, `${stage.id} has no rows yet`);
    }
  });

  test("exactly one stage is marked as where you are", () => {
    for (const signals of [
      EMPTY_SIGNALS,
      { ...EMPTY_SIGNALS, estimateCount: 1 },
      { ...EMPTY_SIGNALS, estimateCount: 1, projectCount: 1 },
      {
        ...EMPTY_SIGNALS,
        estimateCount: 1,
        acceptedEstimateCount: 1,
        projectCount: 1,
        callSheetCount: 1,
      },
    ]) {
      const snapshot = buildOnboardingSnapshot(signals, EMPTY_PROGRESS, "OWNER");
      assert.equal(
        snapshot.stages.filter((stage) => stage.current).length,
        1,
        JSON.stringify(signals),
      );
      assert.equal(
        snapshot.stages.find((stage) => stage.current)?.id,
        snapshot.nextAction.stageId,
      );
    }
  });
});

describe("one dominant next action", () => {
  test("an empty workspace is told to price a real job, and why", () => {
    const snapshot = buildOnboardingSnapshot(
      EMPTY_SIGNALS,
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.equal(snapshot.nextAction.stageId, "estimate");
    assert.equal(snapshot.nextAction.href, "/app/estimator");
    assert.equal(snapshot.nextAction.tone, "start");
    assert.ok(snapshot.nextAction.reason.trim().length > 40);
  });

  test("saved estimates with no award point at accepting one", () => {
    const snapshot = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, estimateCount: 2 },
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.equal(snapshot.nextAction.stageId, "project");
    assert.equal(snapshot.nextAction.href, "/app/estimates");
    assert.match(snapshot.nextAction.reason, /2 estimates are saved/);
  });

  test("a running workspace is given orientation, not an invented chore", () => {
    const snapshot = buildOnboardingSnapshot(
      {
        ...EMPTY_SIGNALS,
        briefCount: 12,
        estimateCount: 14,
        acceptedEstimateCount: 6,
        projectCount: 6,
        callSheetCount: 11,
        shootDayCount: 13,
        wrapPacketCount: 4,
        invoiceCount: 9,
      },
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.equal(snapshot.nextAction.tone, "steady");
    assert.match(snapshot.nextAction.reason, /Nothing here needs your attention/);
  });
});

describe("the workspace step no longer reports a confirmation nobody performed", () => {
  test("signup filling the fields is not confirmation", () => {
    const snapshot = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, workspaceConfigured: true },
      EMPTY_PROGRESS,
      "OWNER",
    );
    const step = snapshot.steps.find((entry) => entry.id === "workspace");

    assert.equal(
      step?.complete,
      false,
      "a brand-new tenant has companyName, homeMarket and prefix filled by signup",
    );
    assert.equal(step?.source, "manual");
    assert.match(step?.detail ?? "", /Nobody has read them yet/);
  });

  test("and it stops saying nobody read them once somebody has", () => {
    const confirmed = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, workspaceConfigured: true },
      { ...EMPTY_PROGRESS, completedSteps: ["workspace"] },
      "OWNER",
    );
    const empty = buildOnboardingSnapshot(EMPTY_SIGNALS, EMPTY_PROGRESS, "OWNER");

    assert.equal(
      confirmed.steps.find((step) => step.id === "workspace")?.detail,
      "Read and confirmed.",
    );
    assert.equal(
      empty.steps.find((step) => step.id === "workspace")?.detail,
      "One or more fields are empty.",
    );
  });

  test("it completes only when the fields are filled AND an owner says so", () => {
    const confirmedOnly = buildOnboardingSnapshot(
      EMPTY_SIGNALS,
      { ...EMPTY_PROGRESS, completedSteps: ["workspace"] },
      "OWNER",
    );
    const both = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, workspaceConfigured: true },
      { ...EMPTY_PROGRESS, completedSteps: ["workspace"] },
      "OWNER",
    );

    assert.equal(
      confirmedOnly.steps.find((step) => step.id === "workspace")?.complete,
      false,
      "clicking cannot substitute for an empty document prefix",
    );
    assert.equal(
      both.steps.find((step) => step.id === "workspace")?.complete,
      true,
    );
  });

  test("the mutation schema accepts the workspace confirmation and nothing invented", () => {
    assert.equal(
      OnboardingMutationSchema.safeParse({
        action: "complete_step",
        stepId: "workspace",
      }).success,
      true,
    );
    assert.equal(
      OnboardingMutationSchema.safeParse({
        action: "complete_step",
        stepId: "first_estimate",
      }).success,
      false,
    );
  });
});

describe("dismissal is recoverable", () => {
  test("a dismissed snapshot still renders the whole page", () => {
    const dismissed = buildOnboardingSnapshot(
      EMPTY_SIGNALS,
      { ...EMPTY_PROGRESS, dismissedAt: "2026-07-20T12:00:00.000Z" },
      "OWNER",
    );

    assert.equal(dismissed.dismissed, true);
    assert.equal(dismissed.stages.length, EXPECTED_STAGES.length);
    assert.ok(dismissed.nextAction.href.startsWith("/app/"));
    assert.ok(dismissed.steps.length > 0);
  });

  test("restart clears the dismissal without inventing business progress", () => {
    const restarted = applyOnboardingMutation(
      {
        version: ONBOARDING_VERSION,
        completedSteps: ["workspace"],
        dismissedAt: "2026-07-20T12:00:00.000Z",
      },
      { action: "restart_onboarding" },
    );
    const snapshot = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, workspaceConfigured: true },
      restarted,
      "OWNER",
    );

    assert.deepEqual(restarted, EMPTY_PROGRESS);
    assert.equal(snapshot.dismissed, false);
    assert.equal(
      snapshot.steps.find((step) => step.id === "workspace")?.complete,
      false,
    );
  });

  test("dismissing keeps completed steps, so coming back is not starting over", () => {
    const dismissed = applyOnboardingMutation(
      { ...EMPTY_PROGRESS, completedSteps: ["workspace"] },
      { action: "dismiss_onboarding" },
      new Date("2026-07-20T12:00:00.000Z"),
    );

    assert.deepEqual(dismissed.completedSteps, ["workspace"]);
    assert.equal(dismissed.dismissedAt, "2026-07-20T12:00:00.000Z");
  });
});

describe("onboarding snapshot", () => {
  test("zero estimates is unactivated and points to the real estimator", () => {
    const snapshot = buildOnboardingSnapshot(
      EMPTY_SIGNALS,
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.equal(snapshot.activated, false);
    assert.equal(snapshot.activationStepId, "first_estimate");
    assert.equal(snapshot.nextAction.href, "/app/estimator");
    assert.equal(snapshot.steps.find((step) => step.id === "first_estimate")?.complete, false);
  });

  test("a persisted estimate is the only activation truth", () => {
    const persistedEstimate = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, estimateCount: 1 },
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.equal(persistedEstimate.activated, true);
    assert.equal(
      persistedEstimate.steps.find((step) => step.id === "first_estimate")?.complete,
      true,
    );
    assert.equal(
      OnboardingMutationSchema.safeParse({
        action: "complete_step",
        stepId: "first_estimate",
      }).success,
      false,
      "activation cannot be hand-waved through the mutation API",
    );
  });

  test("real rows complete derived milestones and expose bounded counts", () => {
    const snapshot = buildOnboardingSnapshot(
      {
        ...EMPTY_SIGNALS,
        workspaceConfigured: true,
        briefCount: 2,
        estimateCount: 1,
        acceptedEstimateCount: 1,
        personCount: 3,
        projectCount: 1,
        callSheetCount: 2,
        shootDayCount: 3,
        wrapPacketCount: 1,
        invoiceCount: 4,
        projectBudgetCount: 1,
        activeMemberCount: 2,
        rateEntryCount: 12,
        estimatorRateCardCount: 12,
        enabledIntegrationCount: 1,
      },
      { ...EMPTY_PROGRESS, completedSteps: ["workspace"] },
      "OWNER",
    );

    for (const id of [
      "workspace",
      "first_brief",
      "first_estimate",
      "contact",
      "rate_catalog",
      "team",
      "integrations",
    ]) {
      assert.equal(snapshot.steps.find((step) => step.id === id)?.complete, true, id);
    }
    assert.deepEqual(snapshot.counts, {
      briefs: 2,
      estimates: 1,
      acceptedEstimates: 1,
      people: 3,
      projects: 1,
      callSheets: 2,
      shootDays: 3,
      wrapPackets: 1,
      invoices: 4,
      projectBudgets: 1,
      activeMembers: 2,
      rateEntries: 12,
      enabledIntegrations: 1,
    });
  });

  test("negative or non-finite signals cannot reach the map", () => {
    const snapshot = buildOnboardingSnapshot(
      {
        ...EMPTY_SIGNALS,
        callSheetCount: -4,
        shootDayCount: Number.NaN,
        invoiceCount: 2.7,
      },
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.equal(snapshot.counts.callSheets, 0);
    assert.equal(snapshot.counts.shootDays, 0);
    assert.equal(snapshot.counts.invoices, 2);
  });

  test("member and field-producer snapshots omit owner-only requirements", () => {
    for (const role of ["MEMBER", "FIELD_PRODUCER"] as const) {
      // Fully granted, so ROLE is the only variable under test here. The
      // sequence is the same job for every role and the same job for every
      // grant; what the grants change is how much of it you are shown, and
      // that property is owned by the grant tests rather than this one.
      const snapshot = buildOnboardingSnapshot(
        EMPTY_SIGNALS,
        EMPTY_PROGRESS,
        role,
        APP_SECTION_KEYS,
      );
      for (const ownerOnlyId of ["workspace", "rate_catalog", "team", "integrations"]) {
        assert.equal(
          snapshot.steps.some((step) => step.id === ownerOnlyId),
          false,
          `${role}:${ownerOnlyId}`,
        );
      }
      assert.equal(
        snapshot.stages.length,
        EXPECTED_STAGES.length,
        "the sequence is the same job for every role",
      );

      // And with nothing granted the same role sees no stage at all, so the
      // filter is doing the work rather than the role being a proxy for it.
      assert.deepEqual(
        buildOnboardingSnapshot(EMPTY_SIGNALS, EMPTY_PROGRESS, role, []).stages,
        [],
        `${role} holding no section must be offered no stage`,
      );
    }
  });

  test("the worked example appears only when that tenant holds one", () => {
    const absent = buildOnboardingSnapshot(EMPTY_SIGNALS, EMPTY_PROGRESS, "OWNER");
    const present = buildOnboardingSnapshot(
      { ...EMPTY_SIGNALS, exampleProjectId: "example-project-123" },
      EMPTY_PROGRESS,
      "OWNER",
    );

    assert.equal(absent.workedExample.present, false);
    assert.equal(absent.steps.some((step) => step.id === "guided_example"), false);

    assert.equal(present.workedExample.present, true);
    assert.equal(
      present.workedExample.href,
      "/app/production/projects/example-project-123/guide",
    );
    assert.equal(
      present.workedExample.removalHref,
      "/app/system/workspace#guided-example",
      "a producer must always be able to find how to delete the fiction",
    );
  });
});

describe("onboarding mutations", () => {
  test("strict validation rejects unknown ids and extra fields", () => {
    assert.equal(
      OnboardingMutationSchema.safeParse({
        action: "complete_step",
        stepId: "project",
      }).success,
      false,
    );
    assert.equal(
      OnboardingMutationSchema.safeParse({
        action: "dismiss_onboarding",
        unexpected: true,
      }).success,
      false,
    );
  });

  test("manual completion is sorted, unique, and idempotent", () => {
    const once = applyOnboardingMutation(EMPTY_PROGRESS, {
      action: "complete_step",
      stepId: "guided_example",
    });
    const twice = applyOnboardingMutation(once, {
      action: "complete_step",
      stepId: "guided_example",
    });

    assert.deepEqual(once, twice);
    assert.deepEqual(twice.completedSteps, ["guided_example"]);
  });

  test("a stored step id this version retired is dropped, not resurrected", () => {
    const migrated = applyOnboardingMutation(
      {
        version: 1,
        completedSteps: ["estimate_review", "guided_example"],
        dismissedAt: null,
      },
      { action: "complete_step", stepId: "workspace" },
    );

    assert.deepEqual(migrated.completedSteps, ["guided_example", "workspace"]);
    assert.equal(migrated.version, ONBOARDING_VERSION);
  });
});

describe("product guidance registry", () => {
  test("most-specific route wins", () => {
    assert.equal(resolveGuidanceTopic("/app/estimates/catalog")?.id, "rate_catalog");
    assert.equal(resolveGuidanceTopic("/app/estimates/abc")?.id, "estimates");
    assert.equal(resolveGuidanceTopic("/app/project-engine/new")?.id, "new_intake");
    assert.equal(
      resolveGuidanceTopic("/app/production/projects/project-123/shotlists")?.id,
      "projects",
    );
  });

  /*
   * COVERAGE MOVED, AND GOT TEETH: tests/platform/page-guidance.test.ts.
   *
   * The test that stood here walked APP_NAV's TOP LEVEL and asserted only that
   * `resolveGuidanceTopic` returned something. Both halves let real holes
   * through. Every gap found later was a nav CHILD (Traffic, Pre-Pro,
   * Deliverables, Reference, Client Requests), and `resolveGuidanceTopic`
   * matches by prefix, so Sessions and Estimator Rates "had guidance" by
   * inheriting the entry for a different screen. The replacement walks every
   * destination at every depth, including the platform-owner rows, and requires
   * the href verbatim in the entry's own `match`.
   *
   * The registry's internal consistency is still this file's business, below.
   */
  test("nav destinations do not silently borrow another screen's entry", () => {
    // The narrow half kept here: the resolver must prefer the more specific
    // entry, which is the property page-guidance.test.ts's exactness check
    // relies on to tell an inherited answer from an owned one.
    assert.notEqual(
      resolveGuidanceTopic("/app/estimates/catalog")?.id,
      resolveGuidanceTopic("/app/estimates")?.id,
    );
  });

  test("topic ids and destinations are unique, internal, and searchable", () => {
    assert.equal(new Set(GUIDANCE_TOPICS.map((topic) => topic.id)).size, GUIDANCE_TOPICS.length);
    for (const topic of GUIDANCE_TOPICS) {
      assert.ok(topic.primaryAction.href.startsWith("/app"), topic.id);
      assert.ok(topic.searchTerms.length > 0, topic.id);
      assert.equal(topic.match.some((prefix) => prefix.startsWith("/app")), true, topic.id);
    }
  });
});
