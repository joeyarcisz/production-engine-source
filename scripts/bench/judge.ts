/**
 * Blind pairwise LLM judge. Presents two estimates (provenance + model names
 * stripped) for the same brief, order-randomized across two passes. A stable
 * winner requires both passes to agree; order-flip disagreement = tie.
 *
 * ARM A's structured three-path estimate is rendered to a clean client-facing
 * document so both sides are judged as a producer would receive them.
 */
import { generateObject } from "ai";
import { z } from "zod";
import {
  normalizeThreePathEstimateMoney,
  threePathGrandTotals,
} from "@/lib/estimate-money";
import { estimateGrandTotal } from "@/lib/estimate-money";
import type { GenerateEstimateInput } from "@/lib/estimator-tools";
import { JUDGE_MODEL, type BenchBrief } from "./fixtures";
import { estCost, type Usage } from "./harness";

function usd(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

/**
 * Render the ARM A tool payload as the client-grade paper the product panel
 * shows (app/estimator/EstimatorClient.tsx): humanized category groups with
 * subtotals, producer-standard rate phrasing, percent lines resolved to real
 * dollars against their named base (exactly what the server recompute does),
 * provenance shown when the payload carries rateBasis, and the
 * recommendation, price movers, assumptions, flags, and terms as labeled
 * sections. Faithful: no content added or removed relative to the payload.
 */
export function renderEstimateToText(estimate: GenerateEstimateInput): string {
  const normalized = normalizeThreePathEstimateMoney(estimate);
  const totals = threePathGrandTotals(normalized);
  const pathTotals: Record<"minimum" | "right" | "premium", number> = {
    minimum: totals.minimum,
    right: totals.right,
    premium: totals.premium,
  };

  const humanize = (s: string) =>
    s.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

  const PATH_LABELS: Record<"minimum" | "right" | "premium", string> = {
    minimum: "Minimum",
    right: "Right",
    premium: "Premium",
  };
  const PERCENT_BASE_LABEL: Record<string, string> = {
    PERCENT_OF_TOTAL: "of production subtotal",
    PERCENT_OF_BTL: "of below-the-line costs",
    PERCENT_OF_PAYROLL: "of crew and talent labor",
  };

  const rateDetail = (li: {
    rateType: string;
    unitRate: number;
    quantity: number;
    days?: number;
    lineTotal: number;
  }): string => {
    if (li.rateType.startsWith("PERCENT_OF_")) {
      const resolvedBase =
        li.unitRate > 0
          ? ` (${usd(Math.round(li.lineTotal / (li.unitRate / 100)))})`
          : "";
      return `${li.unitRate}% ${PERCENT_BASE_LABEL[li.rateType] ?? "of subtotal"}${resolvedBase}`;
    }
    const qty = li.quantity ?? 1;
    const days = li.days ?? 1;
    if (li.rateType === "DAY") {
      const qtyPart = qty !== 1 ? `${qty} x ` : "";
      return `${usd(li.unitRate)}/day, ${qtyPart}${days} day${days === 1 ? "" : "s"}`;
    }
    if (li.rateType === "HOUR") {
      return `${usd(li.unitRate)}/hour, ${qty * days} hours`;
    }
    if (li.rateType === "PER_MILE") {
      return `$${(li.unitRate / 100).toFixed(2)}/mile, ${qty * days} miles`;
    }
    return `flat${qty * days !== 1 ? `, ${qty * days} units` : ""}`;
  };

  const lines: string[] = [];
  lines.push("PRODUCTION ESTIMATE");
  lines.push(estimate.title);
  lines.push(`Project type: ${estimate.projectType} | Market: ${estimate.market}`);
  lines.push("");
  lines.push("OPTIONS AT A GLANCE");
  for (const key of ["minimum", "right", "premium"] as const) {
    const marker = estimate.recommendedPath === key ? " (recommended)" : "";
    lines.push(`- ${PATH_LABELS[key]}${marker}: ${usd(pathTotals[key])}. ${normalized.paths[key].summary ?? ""}`);
  }
  lines.push("");

  for (const key of ["minimum", "right", "premium"] as const) {
    const p = normalized.paths[key];
    const marker = estimate.recommendedPath === key ? " (RECOMMENDED)" : "";
    lines.push(`================ OPTION: ${PATH_LABELS[key].toUpperCase()}${marker}  ${usd(pathTotals[key])} ================`);
    lines.push(`Shoot days: ${estimate.paths[key].shootDays} | Crew: ${estimate.paths[key].crewShape}`);
    lines.push("");
    const groups = new Map<string, typeof p.lineItems>();
    for (const li of p.lineItems) {
      const arr = groups.get(li.category) ?? [];
      arr.push(li);
      groups.set(li.category, arr);
    }
    for (const [category, items] of groups) {
      const subtotal = items.reduce((s, li) => s + (li.lineTotal || 0), 0);
      lines.push(`${humanize(category)}  (${usd(subtotal)})`);
      for (const li of items) {
        const basis = (li as { rateBasis?: string | null }).rateBasis;
        const provenance = basis && String(basis).trim() ? `  [basis: ${basis}]` : "";
        const note = li.notes && String(li.notes).trim() ? ` (${li.notes})` : "";
        lines.push(`  ${li.name}: ${rateDetail(li)} = ${usd(li.lineTotal)}${note}${provenance}`);
      }
    }
    lines.push(`${PATH_LABELS[key]} total: ${usd(pathTotals[key])}`);
    if (p.notIncluded && p.notIncluded.length) {
      lines.push(`Not included in this option: ${p.notIncluded.join("; ")}`);
    }
    if (p.whyTheseNumbers) lines.push(`Why these numbers: ${p.whyTheseNumbers}`);
    lines.push("");
  }

  lines.push(
    `OUR RECOMMENDATION: ${PATH_LABELS[estimate.recommendedPath]} at ${usd(pathTotals[estimate.recommendedPath])}. ${normalized.recommendationReason ?? estimate.recommendationReason}`,
  );
  if (normalized.priceMovers?.length) {
    lines.push("");
    lines.push("WHAT MOVES THE PRICE");
    for (const m of normalized.priceMovers) lines.push(`- ${m}`);
  }
  if (normalized.assumptions?.length) {
    lines.push("");
    lines.push("ASSUMPTIONS");
    for (const a of normalized.assumptions) lines.push(`- ${a}`);
  }
  if (normalized.warnings?.length) {
    lines.push("");
    // Match the product's own section heading (EstimatorClient / share page use
    // "Warnings"); the prior "FLAGS FOR YOUR ATTENTION" overstated what the
    // client actually sees and read as an internal QA panel to blind judges.
    lines.push("Warnings");
    for (const w of normalized.warnings) lines.push(`- ${w}`);
  }
  if (normalized.terms?.length) {
    lines.push("");
    lines.push("TERMS");
    for (const t of normalized.terms) lines.push(`- ${t}`);
  }
  return lines.join("\n");
}

const winnerEnum = z.enum(["A", "B", "tie"]);
const dimResult = z.object({ winner: winnerEnum, note: z.string() });

const judgeSchema = z.object({
  rateRealism: dimResult.describe("Which estimate uses more realistic, market-appropriate rates a working producer would recognize?"),
  scopeCompleteness: dimResult.describe("Which covers scope more completely: fewer forgotten line items, categories, or risks?"),
  moneyTrust: dimResult.describe("Which has more internally trustworthy money math (totals that add up, no hand-waving)?"),
  sendability: dimResult.describe("Which is more sendable to a client as-is: assumptions, exclusions, terms, usage, professionalism?"),
  decisionUsefulness: dimResult.describe("Which better helps the client make a decision (options, recommendation, tradeoffs)?"),
  overall: winnerEnum.describe("Overall: which estimate is the stronger professional deliverable?"),
  rationale: z.string().describe("One paragraph explaining the overall verdict."),
});

export type JudgeVerdict = z.infer<typeof judgeSchema>;

const JUDGE_SYSTEM =
  "You are a senior commercial video producer and executive producer evaluating two production estimates for the SAME client brief. " +
  "Judge only on professional quality. Ignore formatting differences and length; a longer estimate is not automatically better. " +
  "Be decisive: use 'tie' on a dimension only when they are genuinely indistinguishable. Never guess which tool or model produced either estimate.";

function buildJudgePrompt(brief: string, first: string, second: string): string {
  return (
    `CLIENT BRIEF:\n${brief}\n\n` +
    `=== ESTIMATE A ===\n${first}\n\n` +
    `=== ESTIMATE B ===\n${second}\n\n` +
    "Compare ESTIMATE A and ESTIMATE B on each dimension, then give an overall verdict. " +
    "A working producer in this market is the audience. Which would you rather send a client?"
  );
}

export type PairJudgement = {
  briefId: string;
  baselineKey: string;
  /** Final stable winner: "armA" | "baseline" | "tie". */
  winner: "armA" | "baseline" | "tie";
  pass1: JudgeVerdict;
  pass2: JudgeVerdict;
  /** Per-dimension stable winner mapped to arms (tie if the two passes disagree). */
  dimensions: Record<string, "armA" | "baseline" | "tie">;
  usage: Usage;
  costUsd: number;
};

const DIMS = ["rateRealism", "scopeCompleteness", "moneyTrust", "sendability", "decisionUsefulness"] as const;

function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}
function normUsage(u: unknown): Usage {
  const x = (u ?? {}) as Record<string, number>;
  const i = Number(x.inputTokens ?? x.promptTokens ?? 0) || 0;
  const o = Number(x.outputTokens ?? x.completionTokens ?? 0) || 0;
  return { inputTokens: i, outputTokens: o, totalTokens: Number(x.totalTokens ?? i + o) || i + o };
}

async function runOneJudgePass(brief: string, first: string, second: string): Promise<{ verdict: JudgeVerdict; usage: Usage }> {
  const { object, usage } = await generateObject({
    model: JUDGE_MODEL,
    schema: judgeSchema,
    system: JUDGE_SYSTEM,
    prompt: buildJudgePrompt(brief, first, second),
    temperature: 0,
  });
  return { verdict: object, usage: normUsage(usage) };
}

/**
 * Judge ARM A vs one baseline. Pass 1: A=armA, B=baseline. Pass 2 swaps order.
 * Maps each pass's letter verdict to arms, then requires agreement.
 */
export async function judgePair(
  brief: BenchBrief,
  baselineKey: string,
  armAText: string,
  baselineText: string,
): Promise<PairJudgement> {
  // Pass 1: ARM A is "A".
  const p1 = await runOneJudgePass(brief.brief, armAText, baselineText);
  // Pass 2: ARM A is "B" (order swapped).
  const p2 = await runOneJudgePass(brief.brief, baselineText, armAText);

  const p1Arm = (w: "A" | "B" | "tie"): "armA" | "baseline" | "tie" => (w === "A" ? "armA" : w === "B" ? "baseline" : "tie");
  const p2Arm = (w: "A" | "B" | "tie"): "armA" | "baseline" | "tie" => (w === "A" ? "baseline" : w === "B" ? "armA" : "tie");

  const o1 = p1Arm(p1.verdict.overall);
  const o2 = p2Arm(p2.verdict.overall);
  const winner: "armA" | "baseline" | "tie" = o1 === o2 ? o1 : "tie";

  const dimensions: Record<string, "armA" | "baseline" | "tie"> = {};
  for (const d of DIMS) {
    const d1 = p1Arm(p1.verdict[d].winner);
    const d2 = p2Arm(p2.verdict[d].winner);
    dimensions[d] = d1 === d2 ? d1 : "tie";
  }

  const usage = addUsage(p1.usage, p2.usage);
  return {
    briefId: brief.id,
    baselineKey,
    winner,
    pass1: p1.verdict,
    pass2: p2.verdict,
    dimensions,
    usage,
    costUsd: estCost(JUDGE_MODEL, usage),
  };
}

/** For ARM B text passed straight through (already client-facing prose). */
export function armBAsText(text: string): string {
  return text;
}

/** Grand total of a normalized path's line items (re-export helper). */
export function pathTotal(items: Parameters<typeof estimateGrandTotal>[0]): number {
  return estimateGrandTotal(items);
}
