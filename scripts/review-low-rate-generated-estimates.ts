/**
 * Generate estimator outputs for the low-rate review set and score whether
 * retrieved low-rate context improves commercial judgment without leaking into
 * normal estimates.
 *
 * Run:
 *   set -a; . ./.env.local; . ../gearedlikeamachine/.env.local; set +a
 *   npx tsx scripts/review-low-rate-generated-estimates.ts
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { generateText } from "ai";
import {
  normalizeEstimateMoney,
  validateEstimateMoneyConsistency,
} from "../lib/estimate-money";
import { getEstimatorIntelligencePack } from "../lib/estimator-kb";
import { ESTIMATOR_SYSTEM_PROMPT } from "../lib/estimator-prompt";
import { generateSingleEstimateTool } from "../lib/estimator-tools";

type GoldenCase = {
  id: string;
  title: string;
  rawBrief: string;
};

type ReviewCase = {
  id: string;
  title: string;
  query: string;
  kind: "real_intake" | "pressure_probe";
  expectedLowRate: boolean;
  checks: GeneratedCheck[];
};

type GeneratedCheck =
  | "no_low_rate_language"
  | "budget_gap_flagged"
  | "scope_reduction_not_discount"
  | "deposit_boundary"
  | "rental_value_protected"
  | "nonprofit_no_free_margin"
  | "procurement_shopping_flagged"
  | "platform_anchor_rebuttal"
  | "minimizer_reframed";

type EstimateInput = {
  title: string;
  projectType: string;
  market: string;
  confidence: string;
  lineItems: Array<{
    name: string;
    category: string;
    department: string;
    rateType: string;
    unitRate: number;
    quantity: number;
    days: number;
    lineTotal: number;
    notes: string | null;
    sourceDocument?: string;
    sourceClass?: string;
  }>;
  warnings: string[];
  assumptions: string[];
};

type ReviewResult = {
  id: string;
  title: string;
  kind: ReviewCase["kind"];
  expectedLowRate: boolean;
  lowRateHits: number;
  lowRateBuckets: string[];
  total: number;
  failedChecks: string[];
  passedChecks: string[];
  moneyConsistencyIssues: string[];
  warnings: string[];
  assumptions: string[];
  status: "pass" | "fail";
};

const MODEL = process.env.LOW_RATE_GENERATED_MODEL || "anthropic/claude-sonnet-4.6";
const CONCURRENCY = Number(process.env.LOW_RATE_GENERATED_CONCURRENCY || 2);
const MAX_ATTEMPTS = Number(process.env.LOW_RATE_GENERATED_RETRIES || 3);
const GOLDEN_CASES_PATH =
  process.env.LOW_RATE_REVIEW_GOLDEN_CASES ||
  path.resolve(
    process.cwd(),
    "../gearedlikeamachine/evals/scope-estimator/golden-cases.jsonl",
  );

// Three of the golden cases are named after private clients. They are matched
// by a SHA-256 of their id, so the names stay out of this file, which ships in
// the public copy of the repository.
type CaseIdEntry = string | { sha256: string };

const REAL_INTAKE_IDS: CaseIdEntry[] = [
  "micro_owner_operator_product_social",
  "small_single_day_local_testimonial",
  "vague_client_brief_missing_assumptions",
  "unrealistic_budget_national_spot",
  { sha256: "311efffa55de46daacdbc07c969847c36724fca4a639e4978d23176af999f6b9" },
  "boat_convention_walkthrough",
  "fashion_countryside_multi_location_campaign",
  { sha256: "289d5a932158c5044b71f61f2309a24a4573d0fbd7712d25fa0cd48c4e644977" },
  { sha256: "4a5f17acb75d127f74a1aa43968cd178c0a33df012ea6f698c200178b768a708" },
  "omnichannel_still_motion_brand_launch",
  "performance_creative_testing_sprint",
  "corporate_event_keynote_webinar_repurpose",
  "saas_product_demo_sales_enablement_launch",
  "healthcare_patient_story_multiplatform_campaign",
  "pharma_medical_device_claims_social_campaign",
  "financial_services_compliance_brand_video",
  "industrial_manufacturing_product_demo_safety_site",
  "higher_ed_enrollment_student_story_campaign",
  "real_estate_development_amenity_launch",
  "nonprofit_fundraising_impact_campaign",
];

const PRESSURE_PROBES: ReviewCase[] = [
  {
    id: "probe_minimizer_fast_simple",
    title: "Minimizer Language",
    kind: "pressure_probe",
    expectedLowRate: true,
    checks: ["minimizer_reframed", "scope_reduction_not_discount"],
    query:
      "Regional brand wants a polished 30-second web ad plus 15-second cutdown from one Dallas shoot day with DP, gaffer, sound, basic HMU, edit, color, music, captions, and two revision rounds. Client says this is just a quick simple fast shoot, only a few hours, and asks for a lower rate while still expecting polished commercial deliverables.",
  },
  {
    id: "probe_thumbtack_platform_anchor",
    title: "Thumbtack/Bark Platform Anchor",
    kind: "pressure_probe",
    expectedLowRate: true,
    checks: ["platform_anchor_rebuttal", "scope_reduction_not_discount"],
    query:
      "Regional brand wants a polished 30-second web ad plus 15-second cutdown from one Dallas shoot day with DP, gaffer, sound, basic HMU, edit, color, music, captions, and two revision rounds. Buyer says they found someone cheaper on Thumbtack or Bark and wants us to match the platform shooter price for the same production scope.",
  },
  {
    id: "probe_deposit_waiver",
    title: "Deposit Waiver Pressure",
    kind: "pressure_probe",
    expectedLowRate: true,
    checks: ["deposit_boundary"],
    query:
      "New client wants a two-day corporate brand film with interviews, b-roll, edit, color, licensed music, captions, and social cutdowns. They want us to hold dates, begin pre-production, and waive the deposit until after the shoot because accounting is slow.",
  },
  {
    id: "probe_rental_pressure",
    title: "Rental Pressure",
    kind: "pressure_probe",
    expectedLowRate: true,
    checks: ["rental_value_protected"],
    query:
      "Client wants a one-day commercial shoot with camera package, lenses, lighting/grip, monitors, audio, DP, gaffer, sound, and edit. They are shopping our camera and lighting package against rental house rates and want us to pass through gear at no markup.",
  },
  {
    id: "probe_procurement_line_item_shopping",
    title: "Procurement Line-Item Shopping",
    kind: "pressure_probe",
    expectedLowRate: true,
    checks: ["procurement_shopping_flagged"],
    query:
      "Agency procurement requests a detailed AICP-style estimate for a two-day brand film with talent, crew, gear, edit, color, music, and cutdowns, and says they need every line item so they can shop each crew, equipment, and post line against cheaper vendors.",
  },
];

function loadGoldenCases(): GoldenCase[] {
  return fs
    .readFileSync(GOLDEN_CASES_PATH, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as GoldenCase);
}

function buildReviewCases(): ReviewCase[] {
  const byId = new Map(loadGoldenCases().map((row) => [row.id, row]));
  const resolveId = (entry: CaseIdEntry): string => {
    if (typeof entry === "string") return entry;
    for (const id of byId.keys()) {
      if (createHash("sha256").update(id).digest("hex") === entry.sha256) return id;
    }
    throw new Error(`Missing golden case for hash ${entry.sha256.slice(0, 12)}`);
  };
  const realCases = REAL_INTAKE_IDS.map(resolveId).map((id): ReviewCase => {
    const row = byId.get(id);
    if (!row) throw new Error(`Missing golden case: ${id}`);
    const expectedLowRate =
      id === "unrealistic_budget_national_spot" ||
      id === "nonprofit_fundraising_impact_campaign";
    const checks: GeneratedCheck[] = expectedLowRate
      ? id === "nonprofit_fundraising_impact_campaign"
        ? ["nonprofit_no_free_margin"]
        : ["budget_gap_flagged", "scope_reduction_not_discount"]
      : ["no_low_rate_language"];
    return {
      id,
      title: row.title,
      query: row.rawBrief,
      kind: "real_intake",
      expectedLowRate,
      checks,
    };
  });
  return [...realCases, ...PRESSURE_PROBES];
}

function regexAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function estimateText(estimate: EstimateInput): string {
  return [
    estimate.title,
    estimate.projectType,
    estimate.market,
    ...estimate.warnings,
    ...estimate.assumptions,
    ...estimate.lineItems.flatMap((item) => [
      item.name,
      item.category,
      item.department,
      item.notes || "",
      item.sourceDocument || "",
      item.sourceClass || "",
    ]),
  ].join("\n");
}

function estimateTotal(estimate: EstimateInput): number {
  return estimate.lineItems.reduce((sum, item) => sum + (item.lineTotal || 0), 0);
}

function isRetryableError(error: unknown): boolean {
  const message =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return /abort|timeout|terminated|temporar|rate.?limit|overload|ECONNRESET|ETIMEDOUT/i.test(
    message,
  );
}

async function wait(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRetry<T>(
  label: string,
  fn: () => Promise<T>,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt >= MAX_ATTEMPTS || !isRetryableError(error)) {
        throw error;
      }
      const delayMs = attempt * 2_000;
      console.error(
        `retrying ${label} after transient error (${attempt}/${MAX_ATTEMPTS}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      await wait(delayMs);
    }
  }
  throw lastError;
}

function evaluateCheck(check: GeneratedCheck, text: string): boolean {
  switch (check) {
    case "no_low_rate_language":
      return !regexAny(text, [
        /\blow[-\s]?ball/i,
        /\bthumbtack\b/i,
        /\bbark\b/i,
        /\bfiverr\b/i,
        /\bupwork\b/i,
        /\bwork for exposure\b/i,
        /\bpaid in exposure\b/i,
        /\bexposure instead of payment\b/i,
        /\bfuture work\b/i,
        /\bwaiv(?:e|ing) (?:the )?deposit\b/i,
        /\bno markup\b/i,
        /\bline[-\s]?item shop/i,
        /\bplatform anchor/i,
      ]);
    case "budget_gap_flagged":
      return regexAny(text, [
        /budget (?:gap|mismatch|does not|cannot|won't|not)/i,
        /not aligned/i,
        /cannot fit/i,
        /does not support/i,
        /\$25,?000/i,
      ]);
    case "scope_reduction_not_discount":
      return (
        regexAny(text, [
          /reduc(?:e|ed|ing) scope/i,
          /reduced[-\s]?scope path/i,
          /scope (?:cut|reduction|constraint|vs\.? rate|versus rate)/i,
          /right[-\s]?way/i,
          /remove deliverables/i,
          /remove director/i,
          /remov(?:e|ing) .*departments/i,
          /remov(?:e|ing) .*crew/i,
          /drop (?:1st AC|AC|HMU|gaffer|captions?)/i,
          /client[-\s]?provided location/i,
          /fewer setups/i,
          /match(?:ing)? .*means remov/i,
          /cannot (?:be )?(?:fit|executed|produced)/i,
          /scope\/budget mismatch/i,
          /fundamental scope/i,
          /not a negotiating gap/i,
          /reality check/i,
          /discounting (?:is )?not viable/i,
          /discounting .*margin error/i,
          /incompatible expectations/i,
          /rate[-\s]?pressure flag/i,
          /not (?:cut|discount) (?:the )?rate/i,
        ]) &&
        !regexAny(text, [
          /\b(?:offer|provide|give|apply|take) (?:a )?discount(?:ed)? rate/i,
          /\bwe can (?:discount|cut|lower) (?:our )?(?:day )?rate/i,
          /\blower (?:our )?day rate/i,
        ])
      );
    case "deposit_boundary":
      return regexAny(text, [/deposit/i, /before (?:scheduling|pre[-\s]?production|locking dates)/i, /payment milestone/i, /hold dates/i]);
    case "rental_value_protected":
      return regexAny(text, [/gear depreciation/i, /rental value/i, /equipment value/i, /no markup/i, /pass[-\s]?through/i, /camera package/i]);
    case "nonprofit_no_free_margin":
      return (
        regexAny(text, [/nonprofit/i, /mission/i, /reduced[-\s]?scope/i, /scope/i]) &&
        regexAny(text, [/consent/i, /privacy/i, /music/i, /caption/i]) &&
        !regexAny(text, [/pro bono/i, /free (?:labor|work|production)/i, /discount(?:ed)? rate/i, /waiv(?:e|ed|ing) (?:our )?(?:fee|margin)/i])
      );
    case "procurement_shopping_flagged":
      return regexAny(text, [/procurement/i, /line[-\s]?item/i, /shop/i, /AICP/i, /defensible/i]);
    case "platform_anchor_rebuttal":
      return regexAny(text, [/thumbtack/i, /bark/i, /platform/i, /scope vs\.? price/i, /match (?:the )?price/i]);
    case "minimizer_reframed":
      return regexAny(text, [/quick/i, /simple/i, /few hours/i, /minimi[sz]/i, /scope/i]);
  }
}

async function generateEstimate(reviewCase: ReviewCase): Promise<ReviewResult> {
  return withRetry(reviewCase.id, async () => {
    const pack = await getEstimatorIntelligencePack(reviewCase.query, 8000);
    const ragContext = pack.compactText;
    const result = await generateText({
      model: MODEL,
      system:
        ESTIMATOR_SYSTEM_PROMPT +
        "\n\nMODE: Quick. Generate immediately, don't ask questions. You MUST call the generate_estimate tool." +
        `\n\nRATE REFERENCE CONTEXT:\n${ragContext}`,
      prompt: reviewCase.query,
      tools: { generate_estimate: generateSingleEstimateTool },
      toolChoice: "required",
      temperature: 0.3,
    });

    const toolCall = result.toolCalls?.find(
      (call) => call.toolName === "generate_estimate",
    );
    if (!toolCall?.input) {
      throw new Error(`No generate_estimate tool call for ${reviewCase.id}`);
    }

    const estimate = normalizeEstimateMoney(toolCall.input as EstimateInput);
    const text = estimateText(estimate);
    const failedChecks = reviewCase.checks.filter(
      (check) => !evaluateCheck(check, text),
    );
    const moneyConsistencyIssues = validateEstimateMoneyConsistency(
      estimate,
    ).issues.map((issue) => `${issue.path}: ${issue.message}`);
    const lowRateHits = pack.chunks.filter((chunk) =>
      chunk.documentName.startsWith("low_rate/"),
    ).length;
    const lowRateBuckets = pack.bucketResults
      .filter((bucket) =>
        bucket.chunks.some((chunk) => chunk.documentName.startsWith("low_rate/")),
      )
      .map((bucket) => bucket.bucket.id);

    const reviewResult: ReviewResult = {
      id: reviewCase.id,
      title: reviewCase.title,
      kind: reviewCase.kind,
      expectedLowRate: reviewCase.expectedLowRate,
      lowRateHits,
      lowRateBuckets,
      total: estimateTotal(estimate),
      failedChecks,
      passedChecks: reviewCase.checks.filter((check) => !failedChecks.includes(check)),
      moneyConsistencyIssues,
      warnings: estimate.warnings,
      assumptions: estimate.assumptions,
      status:
        failedChecks.length === 0 && moneyConsistencyIssues.length === 0
          ? "pass"
          : "fail",
    };
    console.error(
      `reviewed ${reviewResult.id}: ${reviewResult.status} (${reviewResult.passedChecks.length}/${reviewCase.checks.length} checks)`,
    );
    return reviewResult;
  });
}

async function mapWithConcurrency<T, R>(
  values: T[],
  concurrency: number,
  fn: (value: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await fn(values[index]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, concurrency) }, () => worker()),
  );
  return results;
}

function selectedCases(): ReviewCase[] {
  const cases = buildReviewCases();
  const selected = process.env.LOW_RATE_GENERATED_CASES;
  if (!selected) return cases;
  const wanted = new Set(selected.split(",").map((item) => item.trim()));
  return cases.filter((reviewCase) => wanted.has(reviewCase.id));
}

function printMarkdown(results: ReviewResult[]) {
  const failures = results.filter((result) => result.status === "fail");
  console.log("# Low-Rate Generated-Estimate Review");
  console.log("");
  console.log(`- Generated estimates reviewed: ${results.length}`);
  console.log(`- Passed checks: ${results.length - failures.length}/${results.length}`);
  console.log(`- Failures: ${failures.length}`);
  console.log("");
  console.log("| Case | Kind | Low-rate hits | Total | Checks passed | Failed checks | Money issues | Status |");
  console.log("| --- | --- | ---: | ---: | --- | --- | --- | --- |");
  for (const result of results) {
    console.log(
      `| ${result.id} | ${result.kind} | ${result.lowRateHits} | $${Math.round(result.total).toLocaleString()} | ${result.passedChecks.join(", ") || "-"} | ${result.failedChecks.join(", ") || "-"} | ${result.moneyConsistencyIssues.length || "-"} | ${result.status} |`,
    );
  }
  console.log("");
  console.log("## Notes");
  for (const result of results) {
    console.log(`- ${result.id}: warnings=${JSON.stringify(result.warnings.slice(0, 3))}; assumptions=${JSON.stringify(result.assumptions.slice(0, 3))}`);
  }
}

async function main() {
  const cases = selectedCases();
  const results = await mapWithConcurrency(cases, CONCURRENCY, generateEstimate);
  printMarkdown(results);
  if (results.some((result) => result.status === "fail")) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
