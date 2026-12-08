/** Explicit, synthetic-only live evaluation. Never included in npm test. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { JEV_QUESTIONS, reviewScopeWithJev } from "../lib/ai/jev-scope-review";
import { runWithTenant } from "../lib/tenant-context";

const caseSchema = z.object({
  id: z.string().min(1),
  sourceText: z.string().min(1),
  candidate: z.record(z.string(), z.unknown()),
  expected: z.tuple([z.boolean(), z.boolean(), z.boolean(), z.boolean(), z.boolean()]),
  rationale: z.string(),
});
const keys = ["deliverables_unclear", "filming_duration_unclear", "filming_location_unclear", "usage_unclear", "unsupported_claims"] as const;
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

async function main() {
  const [flag, casePath, outputPath] = process.argv.slice(2);
  if (flag !== "--live-synthetic" || !casePath || !outputPath) {
    throw new Error("Usage: tsx scripts/evaluate-jev-scope-review.ts --live-synthetic CASES.json RESULTS.json");
  }
  if (!process.env.TYPESAFE_API_KEY) throw new Error("TYPESAFE_API_KEY is required in process memory.");
  if (resolve(casePath) === resolve(outputPath)) throw new Error("Do not overwrite frozen cases.");
  if (existsSync(outputPath)) throw new Error("Refusing to overwrite prior results.");
  const raw = readFileSync(casePath, "utf8");
  const cases = z.array(caseSchema).min(1).max(30).parse(JSON.parse(raw));
  if (new Set(cases.map(row => row.id)).size !== cases.length) throw new Error("Duplicate case IDs.");
  const results = [];
  for (const fixture of cases) {
    const started = performance.now();
    const review = await runWithTenant({ tenantId: "jev-synthetic-evaluation" }, () => reviewScopeWithJev(
      { sourceText: fixture.sourceText, candidate: fixture.candidate },
      { env: {
        PE_JEV_REVIEW_ENABLED: "true",
        PE_JEV_REVIEW_TENANT_IDS: "jev-synthetic-evaluation",
        TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY,
      } },
    ));
    const actual = keys.map(key => review.probabilities ? review.probabilities[key] >= 0.5 : null);
    results.push({
      id: fixture.id, status: review.status, elapsedMs: Math.round(performance.now() - started),
      expected: fixture.expected, actual, probabilities: review.probabilities,
      mismatches: keys.filter((_, i) => actual[i] !== fixture.expected[i]),
    });
    // No automatic retries, and stop paid calls on provider unavailability.
    if (review.status !== "reviewed") break;
  }
  const summary = {
    completed: results.length, planned: cases.length,
    decisions: results.length * keys.length,
    plannedDecisions: cases.length * keys.length,
    correct: results.reduce((sum, row) => sum + keys.length - row.mismatches.length, 0),
    failingCases: results.filter(row => row.mismatches.length > 0).map(row => row.id),
    allMatched: results.length === cases.length && results.every(row => row.mismatches.length === 0),
    latencyMs: results.map(row => row.elapsedMs).sort((a, b) => a - b),
  };
  writeFileSync(outputPath, JSON.stringify({
    createdAt: new Date().toISOString(), model: "jev-1.13.0", threshold: 0.5,
    casesSha256: digest(raw), questionsSha256: digest(JSON.stringify(JEV_QUESTIONS)),
    adapterSha256: digest(readFileSync(new URL("../lib/ai/jev-scope-review.ts", import.meta.url), "utf8")),
    summary, results,
  }, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(summary));
  if (!summary.allMatched) process.exitCode = 1;
}

void main().catch(() => {
  // Never print provider errors, malformed fixture bodies or process secrets.
  console.error("Evaluation could not complete. Check the arguments, synthetic fixture shape and credential availability.");
  process.exitCode = 1;
});
