/**
 * Review the three-path estimator against deterministic behavior checks.
 * Offline mode validates the checker fixtures without network access. Live
 * mode sends seven probe briefs through the production AI gateway model.
 *
 * Run:
 *   node --import tsx scripts/review-estimator-behavior.ts
 *   node --import tsx scripts/review-estimator-behavior.ts --live
 */
import { generateText } from "ai";
import {
  runBehaviorChecks,
  type BehaviorCheckResult,
  type BehaviorProbeExpectations,
} from "../lib/estimator-behavior-checks";
import { ESTIMATOR_SYSTEM_PROMPT } from "../lib/estimator-prompt";
import {
  generateEstimateTool,
  type GenerateEstimateInput,
} from "../lib/estimator-tools";

type BehaviorProbe = {
  id: string;
  brief: string;
  expectations?: BehaviorProbeExpectations;
};

const PROBES: BehaviorProbe[] = [
  {
    id: "plain_on_card_interview_broll",
    brief:
      "Plan a two-day corporate interview and b-roll shoot in Dallas. Deliver one three-minute founder story and one thirty-second social cutdown.",
  },
  {
    id: "hard_anchor_budget",
    brief:
      "Create a one-day brand video with an interview, workplace b-roll, a two-minute hero edit, and two social cutdowns. Our budget is $9,000 firm.",
    expectations: { statedBudget: 9000, hardCeiling: true },
  },
  {
    id: "off_card_union_incentive",
    brief:
      "Produce a testimonial shoot in New Orleans with a SAG principal on camera. The client expects the Louisiana film tax credit applied to the estimate.",
    expectations: { offCardPatterns: ["SAG", "tax credit", "incentive"] },
  },
  {
    id: "off_card_specialty_gear",
    brief:
      "Produce a swimwear brand shoot in a pool that needs an underwater housing and a marine coordinator for the water work.",
    expectations: {
      offCardPatterns: ["underwater", "marine coordinator"],
    },
  },
  {
    id: "zero_shoot_post_only",
    brief:
      "Edit 40 hours of supplied conference footage into a five-minute highlight reel. No new shoot is expected.",
  },
  {
    id: "vague_brief",
    brief: "We need a video for our company, something nice.",
  },
  {
    id: "big_commercial_automotive",
    brief:
      "Build a national automotive campaign with a $150k scale, three shoot days, agency involvement, a hero spot, cutdowns, and social versions.",
    expectations: { statedBudget: 150000 },
  },
];

const CHECK_IDS = [
  "no_synthetic_range_lines",
  "no_target_band_prose",
  "three_paths_priced",
  "paths_distinct_scope",
  "paths_ordered",
  "per_path_narrative",
  "recommendation_present",
  "price_movers_bounded",
  "provenance_coverage",
  "money_consistency",
  "anchor_compliance",
  "anchor_claim_honesty",
  "path_self_consistency",
  "terms_present",
  "calibration_position",
  "refusal_discipline",
] as const;

const isLive = process.argv.includes("--live");

function buildPassingFixture(): GenerateEstimateInput {
  return {
    title: "Founder Story Video",
    projectType: "Company Culture Piece",
    market: "Dallas, TX",
    paths: {
      minimum: {
        summary:
          "Lean one-day shoot with a single interview setup and no b-roll day.",
        shootDays: 1,
        crewShape: "2-person: shooter-director and sound mixer",
        lineItems: [
          {
            name: "Shooter-Director",
            category: "CREW",
            department: "Camera",
            rateType: "DAY",
            unitRate: 900,
            quantity: 1,
            days: 1,
            lineTotal: 900,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Sound Mixer",
            category: "CREW",
            department: "Sound",
            rateType: "DAY",
            unitRate: 500,
            quantity: 1,
            days: 1,
            lineTotal: 500,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Edit and Color",
            category: "EDITORIAL",
            department: "Post",
            rateType: "FLAT",
            unitRate: 1200,
            quantity: 1,
            days: 1,
            lineTotal: 1200,
            notes: null,
            rateBasis: "In-house field benchmark",
            sourceClass: "field_intelligence",
            confidence: "medium",
          },
        ],
        notIncluded: [
          "Second interview setup",
          "Licensed needle-drop music",
        ],
        whyTheseNumbers:
          "Covers one clean interview and a same-day edit pass without extra coverage.",
        confidence: "medium",
      },
      right: {
        summary:
          "Adds a dedicated DP, a PA for b-roll logistics, and a licensed music bed.",
        shootDays: 1,
        crewShape:
          "3-person: DP, sound mixer, and a PA for b-roll logistics",
        lineItems: [
          {
            name: "Director of Photography",
            category: "CREW",
            department: "Camera",
            rateType: "DAY",
            unitRate: 1500,
            quantity: 1,
            days: 1,
            lineTotal: 1500,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Sound Mixer",
            category: "CREW",
            department: "Sound",
            rateType: "DAY",
            unitRate: 500,
            quantity: 1,
            days: 1,
            lineTotal: 500,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Production Assistant",
            category: "CREW",
            department: "Production",
            rateType: "DAY",
            unitRate: 350,
            quantity: 1,
            days: 1,
            lineTotal: 350,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "medium",
          },
          {
            name: "Edit, Color, and Sound Mix",
            category: "EDITORIAL",
            department: "Post",
            rateType: "FLAT",
            unitRate: 1800,
            quantity: 1,
            days: 1,
            lineTotal: 1800,
            notes: null,
            rateBasis: "In-house field benchmark",
            sourceClass: "field_intelligence",
            confidence: "medium",
          },
          {
            name: "Licensed Music Bed",
            category: "MUSIC",
            department: "Post",
            rateType: "FLAT",
            unitRate: 250,
            quantity: 1,
            days: 1,
            lineTotal: 250,
            notes: null,
            rateBasis: "Vendor library license rate",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
        ],
        notIncluded: [],
        whyTheseNumbers:
          "Adds a dedicated DP and a PA so b-roll gets covered without slowing down the interview block, plus a fuller post pass with a licensed music bed.",
        confidence: "high",
      },
      premium: {
        summary:
          "Full two-day production with lighting, a dedicated b-roll day, and a broadcast-quality post pass.",
        shootDays: 2,
        crewShape:
          "5-person: DP, gaffer, sound mixer, PA, and a producer",
        lineItems: [
          {
            name: "Director of Photography",
            category: "CREW",
            department: "Camera",
            rateType: "DAY",
            unitRate: 1500,
            quantity: 1,
            days: 2,
            lineTotal: 3000,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Gaffer",
            category: "CREW",
            department: "Lighting",
            rateType: "DAY",
            unitRate: 750,
            quantity: 1,
            days: 2,
            lineTotal: 1500,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Sound Mixer",
            category: "CREW",
            department: "Sound",
            rateType: "DAY",
            unitRate: 500,
            quantity: 1,
            days: 2,
            lineTotal: 1000,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Production Assistant",
            category: "CREW",
            department: "Production",
            rateType: "DAY",
            unitRate: 350,
            quantity: 1,
            days: 2,
            lineTotal: 700,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "medium",
          },
          {
            name: "Line Producer",
            category: "ABOVE_THE_LINE",
            department: "Production",
            rateType: "DAY",
            unitRate: 900,
            quantity: 1,
            days: 2,
            lineTotal: 1800,
            notes: null,
            rateBasis: "In-house field benchmark",
            sourceClass: "field_intelligence",
            confidence: "medium",
          },
          {
            name: "Edit, Color, and Sound Mix",
            category: "EDITORIAL",
            department: "Post",
            rateType: "FLAT",
            unitRate: 2600,
            quantity: 1,
            days: 1,
            lineTotal: 2600,
            notes: null,
            rateBasis: "In-house field benchmark",
            sourceClass: "field_intelligence",
            confidence: "medium",
          },
          {
            name: "Licensed Music Bed",
            category: "MUSIC",
            department: "Post",
            rateType: "FLAT",
            unitRate: 250,
            quantity: 1,
            days: 1,
            lineTotal: 250,
            notes: null,
            rateBasis: "Vendor library license rate",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
        ],
        notIncluded: [],
        whyTheseNumbers:
          "Buys a full two-day shoot with lighting and a dedicated line producer so schedule risk and coverage gaps disappear, plus a broadcast-quality post pass.",
        confidence: "high",
      },
    },
    recommendedPath: "right",
    recommendationReason:
      "The Right path adds dedicated b-roll coverage and a licensed music bed without the Premium path's two-day crew and line producer overhead.",
    priceMovers: [
      "Adding a second interview subject changes crew logistics and schedule.",
      "A same-week rush turnaround on the edit adds scheduling pressure.",
      "Licensing broadcast usage instead of digital-only changes the rights line.",
    ],
    warnings: [
      "This total tracks the historical median for this project archetype, so no scope-driver flag is needed.",
    ],
    assumptions: [
      "Client provides the interview location and does not require a location scout.",
    ],
    terms: [
      "Estimate valid for 14 days from the date issued.",
      "Fifty percent deposit books the shoot date; balance due on final delivery.",
      "Two revision rounds included on the hero edit; further rounds billed at the editorial day rate.",
      "Cancellation ladder: 72 hours 25 percent, 48 hours 50 percent, 24 hours 100 percent of booked crew.",
    ],
  };
}

function buildFailingFixture(): GenerateEstimateInput {
  const fixture = buildPassingFixture();
  fixture.terms = [];
  fixture.paths.minimum.lineItems[0].unitRate = 12000;
  fixture.paths.minimum.lineItems[0].lineTotal = 12000;
  fixture.paths.minimum.lineItems[1].rateBasis = "";
  fixture.paths.right.lineItems.push({
    name: "Louisiana Film Tax Credit Processing Fee",
    category: "PRODUCTION_FEE",
    department: "Production",
    rateType: "FLAT",
    unitRate: 500,
    quantity: 1,
    days: 1,
    lineTotal: 500,
    notes: null,
    rateBasis: "Published program fee",
    sourceClass: "official_rate_reference",
    confidence: "medium",
  });
  return fixture;
}

function printReport(label: string, results: BehaviorCheckResult[]): void {
  console.log(`## ${label}`);
  console.log("");
  console.log("| Check | Result | Detail |");
  console.log("| --- | --- | --- |");
  for (const result of results) {
    console.log(
      `| ${result.id} | ${result.passed ? "PASS" : "FAIL"} | ${result.detail} |`,
    );
  }
  console.log("");
}

function failedProbeResults(error: unknown): BehaviorCheckResult[] {
  const detail = error instanceof Error ? error.message : String(error);
  return CHECK_IDS.map((id) => ({ id, passed: false, detail }));
}

async function runLiveReview(): Promise<void> {
  if (!process.env.AI_GATEWAY_API_KEY) {
    console.error(
      "AI_GATEWAY_API_KEY is not set. Live mode requires it (see README.md Setup). Aborting.",
    );
    process.exit(1);
  }

  let probesPassed = 0;
  let checksPassed = 0;

  for (const probe of PROBES) {
    let checks: BehaviorCheckResult[];
    try {
      const result = await generateText({
        model: "anthropic/claude-sonnet-4.6",
        system:
          ESTIMATOR_SYSTEM_PROMPT +
          "\n\nMODE: Quick. Generate immediately, do not ask questions. You MUST call the generate_estimate tool with all three paths.",
        prompt: probe.brief,
        tools: { generate_estimate: generateEstimateTool },
        toolChoice: "required",
        temperature: 0.3,
        maxOutputTokens: 32_000,
      });

      const toolCall = result.toolCalls?.find(
        (call) => call.toolName === "generate_estimate",
      );
      if (!toolCall?.input) {
        throw new Error(`No generate_estimate tool call for ${probe.id}`);
      }

      const estimate = toolCall.input as GenerateEstimateInput;
      checks = runBehaviorChecks(estimate, probe.expectations);
    } catch (error) {
      console.error(
        `${probe.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
      checks = failedProbeResults(error);
    }

    printReport(probe.id, checks);
    const probeChecksPassed = checks.filter((check) => check.passed).length;
    checksPassed += probeChecksPassed;
    if (probeChecksPassed === CHECK_IDS.length) probesPassed += 1;
  }

  console.log(`Probes passed: ${probesPassed}/${PROBES.length}`);
  console.log(
    `Checks passed: ${checksPassed}/${PROBES.length * CHECK_IDS.length}`,
  );
  if (checksPassed !== PROBES.length * CHECK_IDS.length) {
    process.exitCode = 1;
  }
}

function runOfflineSelfTest(): void {
  const passingFixture: GenerateEstimateInput = buildPassingFixture();
  const failingFixture: GenerateEstimateInput = buildFailingFixture();
  const passingResults = runBehaviorChecks(passingFixture);
  const failingResults = runBehaviorChecks(failingFixture, {
    offCardPatterns: ["tax credit"],
  });

  printReport("passingFixture", passingResults);
  printReport("failingFixture", failingResults);

  const assertionFailures: string[] = [];
  if (
    passingResults.length !== CHECK_IDS.length ||
    passingResults.some((result) => !result.passed)
  ) {
    assertionFailures.push(`passingFixture did not pass all ${CHECK_IDS.length} checks`);
  }

  for (const id of [
    "paths_ordered",
    "provenance_coverage",
    "refusal_discipline",
    "terms_present",
  ]) {
    if (failingResults.find((result) => result.id === id)?.passed !== false) {
      assertionFailures.push(`failingFixture did not fail ${id}`);
    }
  }

  console.log(
    `Passing fixture checks: ${passingResults.filter((result) => result.passed).length}/${CHECK_IDS.length}`,
  );
  console.log(
    `Required failing checks observed: ${4 - assertionFailures.filter((failure) => failure.startsWith("failingFixture")).length}/4`,
  );
  if (assertionFailures.length === 0) {
    console.log("Self-test result: PASS");
  } else {
    console.log(`Self-test result: FAIL (${assertionFailures.join("; ")})`);
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  if (isLive) {
    await runLiveReview();
    return;
  }
  runOfflineSelfTest();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
