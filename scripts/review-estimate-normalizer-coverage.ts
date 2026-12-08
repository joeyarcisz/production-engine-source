/**
 * Static guardrail for generated-estimate output paths.
 *
 * This does not replace runtime money-consistency checks. It catches the
 * highest-risk regression: a future UI/review path consuming generated estimate
 * tool output without passing it through normalizeEstimateMoney first.
 *
 * Run:
 *   npx tsx scripts/review-estimate-normalizer-coverage.ts
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(relativePath: string): string {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertContains(
  relativePath: string,
  text: string,
  description: string,
): void {
  assert(
    read(relativePath).includes(text),
    `${relativePath} must ${description}`,
  );
}

function walk(dir: string): string[] {
  const entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
  return entries.flatMap((entry) => {
    const relativePath = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(relativePath);
    return relativePath;
  });
}

const sourceFiles = ["app", "components", "lib", "scripts"]
  .filter((dir) => fs.existsSync(path.join(root, dir)))
  .flatMap(walk)
  .filter((file) => /\.(ts|tsx)$/.test(file))
  .filter((file) => file !== "scripts/review-estimate-normalizer-coverage.ts");

const generatedEstimateConsumers = sourceFiles.filter((file) => {
  const source = read(file);
  return (
    source.includes("tool-generate_estimate") ||
    source.includes('toolName === "generate_estimate"') ||
    source.includes("toolName === 'generate_estimate'")
  );
});

const allowedConsumers = new Set([
  "components/AIEstimatePanel.tsx",
  "scripts/review-low-rate-generated-estimates.ts",
  // Project Engine clone (module 2): the donor scenario-generation pipeline
  // carries its own validation chain, scope-engine-tools zod schema on the
  // tool call, percent-rate validation + guardrails + scenario-range
  // reconciliation on the payload, then integer-cents conversion at the DB
  // write with recomputeEstimateTotalsAndSyncScenario as the server truth.
  "lib/scope-estimate-generation.ts",
  // Module 2 UI surfaces that RENDER generated estimates (no independent
  // money math; totals come from the server recompute):
  "app/app/estimates/new/page.tsx",
  "components/admin/AIEstimatePanel.tsx",
  // Behavior review harness: every scored estimate passes through
  // runBehaviorChecks, whose first step is normalizeThreePathEstimateMoney
  // (pinned below).
  "scripts/review-estimator-behavior.ts",
  // Benchmark generation harness (ARM A): extracts the tool payload and hands
  // it to scripts/bench/score.ts (scoreArmA -> runBehaviorChecks, normalize
  // pinned above) and scripts/bench/judge.ts (renderEstimateToText, normalize
  // pinned below). No money math of its own.
  "scripts/bench/harness.ts",
  // Parallel three-path generator: assembles the three concurrently-built paths
  // and emits them as the SAME raw generate_estimate tool payload the legacy
  // streamText routes shipped. It performs no money math of its own; the same
  // downstream normalizers (AIEstimatePanel.tsx for display/save,
  // estimator-persistence for the DB write, bench score/judge for evaluation)
  // recompute cents exactly as before.
  "lib/estimator-generate.ts",
]);

const unexpectedConsumers = generatedEstimateConsumers.filter(
  (file) => !allowedConsumers.has(file),
);

assert(
  unexpectedConsumers.length === 0,
  `Unexpected generated-estimate consumer(s) without coverage: ${unexpectedConsumers.join(", ")}`,
);

assertContains(
  "components/AIEstimatePanel.tsx",
  "onEstimateGenerated(normalizeThreePathEstimateMoney({",
  "normalize generated three-path estimate tool output before display/save handoff.",
);

assertContains(
  "lib/estimator-behavior-checks.ts",
  "normalizeThreePathEstimateMoney(estimate)",
  "normalize the estimate before running behavior checks.",
);

assertContains(
  "scripts/review-low-rate-generated-estimates.ts",
  "const estimate = normalizeEstimateMoney(toolCall.input as EstimateInput);",
  "normalize generated estimate tool output before generated-review scoring.",
);

assertContains(
  "scripts/bench/judge.ts",
  "const normalized = normalizeThreePathEstimateMoney(estimate);",
  "normalize the generated estimate before rendering it for blind judging.",
);

/*
 * The em-dash pass rides inside the two money normalizers rather than beside
 * them, so every consumer pinned above gets it without a second call to
 * remember. These assertions are what stop it being quietly unhooked: the
 * source gate cannot see generated text, so if this comes loose the only
 * signal is an em dash on a client's estimate, months later.
 */
assertContains(
  "lib/estimate-money.ts",
  "normalizeGeneratedLineDashes({",
  "take the em dashes out of generated line item text (name, department, notes, rateBasis).",
);

// Whitespace-collapsed, so a prettier run cannot fail this on indentation.
const moneySource = read("lib/estimate-money.ts").replace(/\s+/g, " ");
for (const argument of ["warning", "assumption", "text"]) {
  assert(
    moneySource.includes(
      `normalizeGeneratedProse( normalizeProseMoney(${argument}`,
    ),
    `lib/estimate-money.ts must run the em-dash pass on ${argument} AFTER the ` +
      `money pass: the money pass substitutes whole phrases ("the stated ` +
      `amount"), so repunctuating first would be undone.`,
  );
}

console.log("# Estimate Normalizer Coverage Review");
console.log("");
console.log("- Generated-estimate consumer inventory: pass");
console.log("- UI display/save handoff uses normalizeEstimateMoney: pass");
console.log("- Generated-review harness uses normalizeEstimateMoney: pass");
console.log("- Generated text passes through the em-dash normalizer: pass");
