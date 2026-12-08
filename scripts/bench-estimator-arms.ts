/**
 * Benchmark harness: ARM A (PE estimator pipeline, in-process, identical to the
 * public /api/estimates/ai route) vs ARM B (naked baseline prompt) over the
 * frozen brief set. Generates, scores objectively, judges blind-pairwise, and
 * writes an evidence scoreboard.
 *
 * ARM B outputs depend only on (brief, baseline model), never on estimator
 * code, so they are cached in bench-results/_armB-cache and reused across
 * improvement loops. ARM A is regenerated every run.
 *
 * Run (from repo root, with a fresh Vercel OIDC token in the env file):
 *   node --env-file=<scratch>/pulled.env --import tsx scripts/bench-estimator-arms.ts --run baseline-run-1
 * Flags: --briefs a,b  --baselines opus-4.7,gpt-5.6-sol  --no-judge  --armA-only  --refresh-armB
 *        --replay
 *
 * Every paid run records its gateway traffic to bench-results/_gateway-recordings.
 * --replay answers every gateway call from those recordings and never touches
 * the network, so it costs $0. It re-runs everything downstream of the model
 * (guard, finalization, scoring). A call whose request changed since recording
 * fails with a replay miss instead of spending money.
 */
import fs from "node:fs";
import path from "node:path";
import { generateText } from "ai";
import { BENCH_BRIEFS, BASELINE_MODELS, ARM_A_MODEL, type BenchBrief } from "./bench/fixtures";
import { generateArmA, generateArmB, type ArmAResult, type ArmBResult, type Usage } from "./bench/harness";
import { scoreArmA, scoreArmB, median, type ArmAObjective, type ArmBObjective } from "./bench/score";
import { installReplayFetch } from "./bench/replay-fetch";
import { judgePair, renderEstimateToText, type PairJudgement } from "./bench/judge";

const ROOT = process.cwd();
const RESULTS = path.join(ROOT, "bench-results");
const ARMB_CACHE = path.join(RESULTS, "_armB-cache");

// --- Baseline model fallback (if a preview string does not resolve) ---
const FALLBACKS: Record<string, string[]> = {
  "openai/gpt-5.6-sol": ["openai/gpt-5.5-pro", "openai/gpt-5"],
  "google/gemini-3.1-pro-preview": ["google/gemini-3-pro-preview", "google/gemini-2.5-pro"],
  "anthropic/claude-opus-4.7": ["anthropic/claude-opus-4.8"],
};

// --- arg parsing ---
function argVal(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}
const RUN_LABEL = argVal("--run") ?? `run-${new Date().toISOString().replace(/[:.]/g, "-")}`;
const BRIEF_FILTER = argVal("--briefs")?.split(",").map((s) => s.trim());
const BASELINE_FILTER = argVal("--baselines")?.split(",").map((s) => s.trim());
const NO_JUDGE = process.argv.includes("--no-judge");
const ARM_A_ONLY = process.argv.includes("--armA-only");
const REFRESH_ARMB = process.argv.includes("--refresh-armB");
const REPLAY = process.argv.includes("--replay");
const RECORDINGS = path.join(RESULTS, "_gateway-recordings");
if (REPLAY && REFRESH_ARMB) {
  console.error("--replay cannot --refresh-armB: refreshing means calling the models.");
  process.exit(1);
}

const briefs: BenchBrief[] = BRIEF_FILTER ? BENCH_BRIEFS.filter((b) => BRIEF_FILTER.includes(b.id)) : BENCH_BRIEFS;
const baselines = BASELINE_FILTER
  ? BASELINE_MODELS.filter((b) => BASELINE_FILTER.includes(b.key))
  : [...BASELINE_MODELS];

const OUT = path.join(RESULTS, RUN_LABEL);
const RAW = path.join(OUT, "raw");
const SCORES = path.join(OUT, "scores");

// --- io helpers ---
function ensureDir(d: string) {
  fs.mkdirSync(d, { recursive: true });
}
function appendJsonl(file: string, obj: unknown) {
  fs.appendFileSync(file, JSON.stringify(obj) + "\n");
}
function writeJson(file: string, obj: unknown) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
}

// --- cost accounting ---
let cumulativeCost = 0;
const costLog: Array<{ phase: string; model: string; costUsd: number; tokens: number }> = [];
function track(phase: string, model: string, costUsd: number, usage: Usage) {
  // A replayed call was paid for when it was recorded, not now.
  if (REPLAY) costUsd = 0;
  cumulativeCost += costUsd;
  costLog.push({ phase, model, costUsd, tokens: usage.totalTokens });
}
const SOFT_CAP = 120;

async function preflight(): Promise<Map<string, string>> {
  // Resolve each baseline model, falling back if the primary string errors.
  const resolved = new Map<string, string>();
  for (const b of baselines) {
    const candidates = [b.model, ...(FALLBACKS[b.model] ?? [])];
    let chosen: string | null = null;
    for (const m of candidates) {
      try {
        // OpenAI models require max_output_tokens >= 16; keep the probe cheap but valid.
        await generateText({ model: m, prompt: "Reply OK.", maxOutputTokens: 16 });
        chosen = m;
        break;
      } catch (e) {
        console.warn(`  preflight: ${m} unavailable (${e instanceof Error ? e.message.slice(0, 80) : e}); trying fallback`);
      }
    }
    if (!chosen) {
      console.error(`  preflight: NO usable model for baseline ${b.key}; skipping it`);
      continue;
    }
    if (chosen !== b.model) console.warn(`  preflight: baseline ${b.key} using fallback ${chosen}`);
    resolved.set(b.key, chosen);
  }
  return resolved;
}

// --- ARM B cache ---
function armBCachePath(baselineKey: string, briefId: string): string {
  return path.join(ARMB_CACHE, `${baselineKey}__${briefId}.json`);
}
function readArmBCache(baselineKey: string, briefId: string): ArmBResult | null {
  const f = armBCachePath(baselineKey, briefId);
  if (!REFRESH_ARMB && fs.existsSync(f)) {
    try {
      return JSON.parse(fs.readFileSync(f, "utf8")) as ArmBResult;
    } catch {
      return null;
    }
  }
  return null;
}
function writeArmBCache(baselineKey: string, briefId: string, r: ArmBResult) {
  ensureDir(ARMB_CACHE);
  writeJson(armBCachePath(baselineKey, briefId), r);
}

type BriefRecord = {
  brief: BenchBrief;
  armA: ArmAResult;
  armAText: string;
  armAScore: ArmAObjective | null;
  armB: Record<string, ArmBResult>;
  armBScore: Record<string, ArmBObjective>;
  judgements: PairJudgement[];
};

// --- resume support: reload completed work from a prior interrupted run ---
function readJsonl<T>(file: string): T[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l) as T;
      } catch {
        return null;
      }
    })
    .filter((x): x is T => x != null);
}

type PriorState = {
  armA: Map<string, ArmAResult>;
  armBScores: Map<string, ArmBObjective>;
  judgements: Map<string, PairJudgement>;
};

function loadPriorState(): PriorState {
  const armA = new Map<string, ArmAResult>();
  for (const rec of readJsonl<{ briefId: string } & ArmAResult>(path.join(RAW, "armA.jsonl"))) {
    if (rec.ok && rec.estimate) armA.set(rec.briefId, rec);
  }
  const armBScores = new Map<string, ArmBObjective>();
  for (const rec of readJsonl<{ briefId: string; baselineKey: string } & ArmBObjective>(
    path.join(SCORES, "armB-objective.jsonl"),
  )) {
    armBScores.set(`${rec.baselineKey}__${rec.briefId}`, rec);
  }
  const judgements = new Map<string, PairJudgement>();
  for (const rec of readJsonl<PairJudgement>(path.join(SCORES, "judgements.jsonl"))) {
    judgements.set(`${rec.baselineKey}__${rec.briefId}`, rec);
  }
  return { armA, armBScores, judgements };
}

async function main() {
  const gateway = installReplayFetch({ mode: REPLAY ? "replay" : "record", dir: RECORDINGS });
  process.on("exit", () => {
    const { hits, misses, recorded } = gateway.stats;
    console.log(
      REPLAY
        ? `\nREPLAY: ${hits} gateway calls answered from recordings, ${misses} misses, $0 spent.`
        : `\nRECORDED: ${recorded} gateway responses saved to ${RECORDINGS}.`,
    );
  });
  ensureDir(RAW);
  ensureDir(SCORES);
  console.log(`\n=== BENCH RUN: ${RUN_LABEL} ===`);
  console.log(`Briefs: ${briefs.length}  Baselines: ${baselines.map((b) => b.key).join(", ")}  ARM A model: ${ARM_A_MODEL}`);
  console.log(`Judge: ${NO_JUDGE ? "OFF" : "ON"}  ARM-A-only: ${ARM_A_ONLY}\n`);

  // Replay skips the live model probe: a replay miss there would silently
  // swap a baseline for its fallback.
  const resolvedBaselines = ARM_A_ONLY
    ? new Map<string, string>()
    : REPLAY
      ? new Map(baselines.map((b) => [b.key, b.model] as [string, string]))
      : await preflight();
  const prior = loadPriorState();
  if (prior.armA.size > 0) {
    console.log(`RESUME: reusing ${prior.armA.size} ARM A generations, ${prior.judgements.size} judgements from prior run`);
  }

  const records: BriefRecord[] = [];

  for (const brief of briefs) {
    console.log(`\n--- BRIEF ${brief.id} (${brief.archetype}, ${brief.market}) ---`);

    // ARM A (resume-aware: reuse a prior successful generation verbatim)
    let armA: ArmAResult;
    const priorArmA = prior.armA.get(brief.id);
    if (priorArmA) {
      console.log(`  ARM A: reusing prior generation`);
      armA = priorArmA;
    } else {
      console.log(`  ARM A generating...`);
      armA = await generateArmA(brief);
      track("armA", ARM_A_MODEL, armA.costUsd, armA.usage);
      appendJsonl(path.join(RAW, "armA.jsonl"), { briefId: brief.id, ...armA });
    }
    let armAText = "";
    let armAScore: ArmAObjective | null = null;
    if (armA.ok && armA.estimate) {
      // A malformed estimate (e.g. a repair-exhausted hollow path) must not
      // crash the whole run: score it defensively so one bad brief is recorded
      // as a scoring failure and the remaining briefs still run.
      try {
        armAScore = scoreArmA(brief, armA.estimate);
        armAText = renderEstimateToText(armA.estimate);
        if (!priorArmA) {
          appendJsonl(path.join(SCORES, "armA-objective.jsonl"), { briefId: brief.id, ...armAScore });
        }
        console.log(
          `  ARM A: struct=${armAScore.structurallyReliable} behavior=${armAScore.behaviorPassCount}/${armAScore.behaviorTotal} ` +
            `right=$${armAScore.rightTotal} anchors=${armAScore.anchors.length} medDev=${armAScore.medianAnchorDeviation?.toFixed(3) ?? "n/a"} ` +
            `cal=${armAScore.calibration?.position ?? "none"} cost=$${armA.costUsd.toFixed(3)}`,
        );
      } catch (scoreErr) {
        armAScore = null;
        armAText = "";
        console.log(`  ARM A SCORING FAILED: ${scoreErr instanceof Error ? scoreErr.message : String(scoreErr)}`);
      }
    } else {
      console.log(`  ARM A FAILED: ${armA.error}`);
    }

    const rec: BriefRecord = {
      brief,
      armA,
      armAText,
      armAScore,
      armB: {},
      armBScore: {},
      judgements: [],
    };

    if (!ARM_A_ONLY) {
      for (const b of baselines) {
        const model = resolvedBaselines.get(b.key);
        if (!model) continue;
        // ARM B (cache-aware)
        let armB = readArmBCache(b.key, brief.id);
        if (armB) {
          console.log(`  ARM B ${b.key}: cached`);
        } else {
          console.log(`  ARM B ${b.key} generating (${model})...`);
          armB = await generateArmB(brief, model);
          track("armB", model, armB.costUsd, armB.usage);
          if (armB.ok) writeArmBCache(b.key, brief.id, armB);
        }
        rec.armB[b.key] = armB;
        appendJsonl(path.join(RAW, "armB.jsonl"), { briefId: brief.id, baselineKey: b.key, model, ...armB });

        // ARM B objective score (resume-aware)
        if (armB.ok) {
          const priorBScore = prior.armBScores.get(`${b.key}__${brief.id}`);
          let bScore: ArmBObjective;
          if (priorBScore) {
            bScore = priorBScore;
          } else {
            bScore = await scoreArmB(brief, armB.text);
            appendJsonl(path.join(SCORES, "armB-objective.jsonl"), { briefId: brief.id, baselineKey: b.key, ...bScore });
          }
          rec.armBScore[b.key] = bScore;
          console.log(
            `  ARM B ${b.key}: struct=${bScore.structurallyReliable} threePathLike=${bScore.threePathLike} ` +
              `total=${bScore.overallTotal ?? "n/a"} anchors=${bScore.anchors.length} medDev=${bScore.medianAnchorDeviation?.toFixed(3) ?? "n/a"}`,
          );
        }

        // Judge (resume-aware)
        if (!NO_JUDGE && armA.ok && armAText && armB.ok) {
          const priorJudgement = prior.judgements.get(`${b.key}__${brief.id}`);
          if (priorJudgement) {
            rec.judgements.push(priorJudgement);
            console.log(`  JUDGE vs ${b.key}: reused (winner=${priorJudgement.winner})`);
          } else {
            try {
              const j = await judgePair(brief, b.key, armAText, armB.text);
              track("judge", "anthropic/claude-opus-4.7", j.costUsd, j.usage);
              rec.judgements.push(j);
              appendJsonl(path.join(SCORES, "judgements.jsonl"), j);
              console.log(`  JUDGE vs ${b.key}: winner=${j.winner}  (p1=${j.pass1.overall} p2=${j.pass2.overall})`);
            } catch (e) {
              console.warn(`  JUDGE vs ${b.key} FAILED: ${e instanceof Error ? e.message : e}`);
            }
          }
        }
      }
    }

    records.push(rec);
    writeJson(path.join(OUT, "cost.json"), { cumulativeCost, softCap: SOFT_CAP, byPhase: costLog });
    if (cumulativeCost > SOFT_CAP) console.warn(`\n  !! COST SOFT CAP EXCEEDED: $${cumulativeCost.toFixed(2)} > $${SOFT_CAP}\n`);
    console.log(`  [cumulative cost: $${cumulativeCost.toFixed(2)}]`);
  }

  writeScoreboard(records);
  console.log(`\n=== DONE. Scoreboard: ${path.join(OUT, "scoreboard.md")}  Total cost: $${cumulativeCost.toFixed(2)} ===`);
}

// --- aggregation + scoreboard ---
function pct(n: number, d: number): string {
  return d === 0 ? "n/a" : `${((n / d) * 100).toFixed(0)}%`;
}

function writeScoreboard(records: BriefRecord[]) {
  const armAValid = records.filter((r) => r.armA.ok && r.armAScore);
  const armAStructOk = armAValid.filter((r) => r.armAScore!.structurallyReliable).length;
  const armAMedDevs = armAValid.map((r) => r.armAScore!.medianAnchorDeviation).filter((x): x is number => x != null);
  const armAOverallMedDev = median(armAMedDevs);

  const summary: Record<string, unknown> = {
    runLabel: RUN_LABEL,
    armAModel: ARM_A_MODEL,
    briefCount: records.length,
    armA: {
      generated: armAValid.length,
      structurallyReliable: armAStructOk,
      structuralRate: pct(armAStructOk, records.length),
      medianAnchorDeviation: armAOverallMedDev,
    },
    baselines: {},
    cumulativeCost,
  };

  const lines: string[] = [];
  lines.push(`# Estimator Benchmark Scoreboard: ${RUN_LABEL}`);
  lines.push("");
  lines.push(`ARM A model: \`${ARM_A_MODEL}\` (PE estimator pipeline). Briefs: ${records.length}. Generated: ${new Date().toISOString()}.`);
  lines.push("");
  lines.push(`## Win conditions`);
  lines.push("");

  // Structural reliability (ARM A) + per-baseline stats + judge + rate deviation
  const perBaseline: Record<string, {
    label: string;
    judged: number;
    armAWins: number;
    ties: number;
    baselineWins: number;
    medDev: number | null;
    structFail: number;
    structTotal: number;
    dimWins: Record<string, number>;
  }> = {};

  for (const b of baselines) {
    const key = b.key;
    const judged = records.filter((r) => r.judgements.some((j) => j.baselineKey === key));
    const js = records.flatMap((r) => r.judgements.filter((j) => j.baselineKey === key));
    const armAWins = js.filter((j) => j.winner === "armA").length;
    const ties = js.filter((j) => j.winner === "tie").length;
    const baselineWins = js.filter((j) => j.winner === "baseline").length;
    const bScores = records.map((r) => r.armBScore[key]).filter((x): x is ArmBObjective => x != null);
    const bMedDevs = bScores.map((s) => s.medianAnchorDeviation).filter((x): x is number => x != null);
    const structFail = bScores.filter((s) => !s.structurallyReliable).length;
    const dimWins: Record<string, number> = {};
    for (const j of js) {
      for (const [dim, w] of Object.entries(j.dimensions)) {
        if (w === "armA") dimWins[dim] = (dimWins[dim] ?? 0) + 1;
      }
    }
    perBaseline[key] = {
      label: b.label,
      judged: judged.length,
      armAWins,
      ties,
      baselineWins,
      medDev: median(bMedDevs),
      structFail,
      structTotal: bScores.length,
      dimWins,
    };
  }

  // Win condition 1: judge preference
  lines.push(`### 1. Blind pairwise judge preference (ARM A preferred; ties = losses; bar: >= 70% vs every baseline)`);
  lines.push("");
  lines.push(`| Baseline | Judgements | ARM A wins | Ties | Baseline wins | ARM A win rate | Bar met |`);
  lines.push(`| --- | --- | --- | --- | --- | --- | --- |`);
  for (const b of baselines) {
    const p = perBaseline[b.key];
    const total = p.armAWins + p.ties + p.baselineWins;
    const rate = total === 0 ? 0 : p.armAWins / total;
    lines.push(
      `| ${b.label} | ${total} | ${p.armAWins} | ${p.ties} | ${p.baselineWins} | ${(rate * 100).toFixed(0)}% | ${rate >= 0.7 ? "YES" : "NO"} |`,
    );
  }
  lines.push("");

  // Win condition 2: rate deviation
  lines.push(`### 2. Key-rate deviation vs ground truth (lower is better; bar: ARM A strictly below every baseline)`);
  lines.push("");
  lines.push(`ARM A median anchor deviation: **${armAOverallMedDev != null ? armAOverallMedDev.toFixed(3) : "n/a"}**`);
  lines.push("");
  lines.push(`| Baseline | Median anchor deviation | ARM A lower |`);
  lines.push(`| --- | --- | --- |`);
  for (const b of baselines) {
    const p = perBaseline[b.key];
    const lower = armAOverallMedDev != null && p.medDev != null && armAOverallMedDev < p.medDev;
    lines.push(`| ${b.label} | ${p.medDev != null ? p.medDev.toFixed(3) : "n/a"} | ${lower ? "YES" : "NO"} |`);
  }
  lines.push("");

  // Win condition 3: structural reliability
  lines.push(`### 3. Structural reliability (schema-valid three-path + consistent money math)`);
  lines.push("");
  lines.push(`ARM A: **${armAStructOk}/${records.length}** structurally reliable (${pct(armAStructOk, records.length)}). Target: 100%.`);
  lines.push("");
  lines.push(`| Baseline | Structural failure rate (as three-path estimate) |`);
  lines.push(`| --- | --- |`);
  for (const b of baselines) {
    const p = perBaseline[b.key];
    lines.push(`| ${b.label} | ${p.structTotal === 0 ? "n/a" : `${pct(p.structFail, p.structTotal)} (${p.structFail}/${p.structTotal})`} |`);
  }
  lines.push("");

  // Per-dimension judge tally
  lines.push(`### Judge per-dimension (ARM A wins / judgements)`);
  lines.push("");
  const dims = ["rateRealism", "scopeCompleteness", "moneyTrust", "sendability", "decisionUsefulness"];
  lines.push(`| Baseline | ${dims.join(" | ")} |`);
  lines.push(`| --- | ${dims.map(() => "---").join(" | ")} |`);
  for (const b of baselines) {
    const p = perBaseline[b.key];
    const total = p.armAWins + p.ties + p.baselineWins;
    lines.push(`| ${b.label} | ${dims.map((d) => `${p.dimWins[d] ?? 0}/${total}`).join(" | ")} |`);
  }
  lines.push("");

  // ARM A per-brief detail
  lines.push(`## ARM A per-brief detail`);
  lines.push("");
  lines.push(`| Brief | Struct | Behavior | Right total | Cal pos | Anchors (medDev) | Terms |`);
  lines.push(`| --- | --- | --- | --- | --- | --- | --- |`);
  for (const r of records) {
    if (!r.armAScore) {
      lines.push(`| ${r.brief.id} | FAIL(${r.armA.error ?? "?"}) | - | - | - | - | - |`);
      continue;
    }
    const s = r.armAScore;
    lines.push(
      `| ${r.brief.id} | ${s.structurallyReliable ? "OK" : "NO"} | ${s.behaviorPassCount}/${s.behaviorTotal}${s.behaviorFailIds.length ? ` (${s.behaviorFailIds.join(",")})` : ""} | $${s.rightTotal} | ${s.calibration?.position ?? "-"} | ${s.anchors.length} (${s.medianAnchorDeviation?.toFixed(3) ?? "n/a"}) | ${s.termsCount} |`,
    );
  }
  lines.push("");

  // Anchor rate detail (ARM A vs baselines, representative)
  lines.push(`## Anchor rate grounding detail (ARM A)`);
  lines.push("");
  lines.push(`| Brief | Anchor | Rate | Band | In-band | Dev |`);
  lines.push(`| --- | --- | --- | --- | --- | --- |`);
  for (const r of records) {
    if (!r.armAScore) continue;
    for (const a of r.armAScore.anchors) {
      lines.push(`| ${r.brief.id} | ${a.key} | $${a.rate} | $${a.lo}-${a.hi} | ${a.inBand ? "yes" : "no"} | ${a.deviation.toFixed(3)} |`);
    }
  }
  lines.push("");

  // Judge rationale excerpts (representative)
  lines.push(`## Judge rationale excerpts`);
  lines.push("");
  const excerpts = records
    .flatMap((r) => r.judgements.map((j) => ({ briefId: r.brief.id, j })))
    .slice(0, 6);
  for (const { briefId, j } of excerpts) {
    lines.push(`- **${briefId} vs ${j.baselineKey}** → winner: ${j.winner}. ${j.pass1.rationale}`);
  }
  lines.push("");

  // Cost + latency
  const armALat = median(records.filter((r) => r.armA.ok).map((r) => r.armA.latencyMs));
  lines.push(`## Cost & latency`);
  lines.push("");
  lines.push(`- Total gateway spend this run (estimated): **$${cumulativeCost.toFixed(2)}** (soft cap $${SOFT_CAP}).`);
  lines.push(`- ARM A median latency: ${armALat != null ? (armALat / 1000).toFixed(1) : "n/a"}s. ARM A costs more per estimate than a naked call; that is the price of grounding + structure.`);
  lines.push("");

  for (const b of baselines) {
    (summary.baselines as Record<string, unknown>)[b.key] = perBaseline[b.key];
  }
  writeJson(path.join(OUT, "summary.json"), summary);
  fs.writeFileSync(path.join(OUT, "scoreboard.md"), lines.join("\n"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
