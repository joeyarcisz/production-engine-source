/**
 * The estimator opens its UI message stream before generating, and reports
 * each stage and path as it lands. This proves, with an injected generator
 * (no model call), that progress parts precede the final tool part, that the
 * side effect runs between "saving" and "done", and that a generation failure
 * reaches the stream as an error part carrying the mapped message.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { respondWithEstimatorGeneration } from "../../lib/estimator-generate";
import { ESTIMATOR_PROGRESS_PART, pathPreviewFromPath } from "../../lib/estimator-progress";

const path = {
  summary: "Controlled scope",
  shootDays: 1,
  crewShape: "3-person",
  lineItems: [
    { name: "Director/DP", category: "CREW", department: "Production", rateType: "DAY", unitRate: 1200, quantity: 1, days: 1, lineTotal: 1200, notes: null },
    { name: "Color grade", category: "COLOR", department: "Post", rateType: "DAY", unitRate: 1000, quantity: 1, days: 0.5, lineTotal: 500, notes: null },
  ],
  notIncluded: [],
  whyTheseNumbers: "The scope protects the production day.",
  confidence: "medium" as const,
};

async function readSse(res: Response): Promise<Array<Record<string, unknown>>> {
  const text = await res.text();
  return text
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => line.slice(6))
    .filter((body) => body !== "[DONE]")
    .map((body) => JSON.parse(body) as Record<string, unknown>);
}

const baseParams = {
  basePrompt: "system",
  ragContext: "",
  messages: [{ role: "user" as const, content: "Two-day brand film in Dallas" }],
  mode: "quick" as const,
  model: "test/model",
  routeLabel: "test-route",
  streamErrorMessage: (error: unknown) => `mapped:${(error as Error).message}`,
};

test("progress parts stream before the final estimate part, with saving and done around the side effect", async () => {
  const order: string[] = [];
  const res = await respondWithEstimatorGeneration({
    ...baseParams,
    sideEffectPolicy: "best_effort",
    onEstimate: () => {
      order.push("side-effect");
    },
    generate: async (p) => {
      p.onProgress?.({ kind: "stage", stage: "reading" });
      p.onProgress?.({ kind: "stage", stage: "building" });
      for (const key of ["right", "minimum", "premium"] as const) {
        p.onProgress?.({ kind: "path", path: key, status: "started" });
        p.onProgress?.({ kind: "path", path: key, status: "done", preview: pathPreviewFromPath(path) });
      }
      p.onProgress?.({ kind: "stage", stage: "guarding" });
      p.onProgress?.({ kind: "stage", stage: "finalizing" });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { kind: "estimate", estimate: { title: "t" } as any, guard: {} as any, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
    },
  });

  const parts = await readSse(res);
  const progress = parts.filter((p) => p.type === ESTIMATOR_PROGRESS_PART);
  const stages = progress.map((p) => (p.data as { kind: string; stage?: string; path?: string; status?: string }));
  assert.equal(stages[0]?.stage, "reading");
  assert.ok(stages.some((s) => s.kind === "path" && s.path === "premium" && s.status === "done"));
  const lastProgressIndex = parts.map((p) => p.type).lastIndexOf(ESTIMATOR_PROGRESS_PART);
  const toolIndex = parts.findIndex((p) => p.type === "tool-input-available" && p.toolName === "generate_estimate");
  assert.ok(toolIndex > lastProgressIndex, "the estimate lands after the last progress part");
  const stageNames = stages.filter((s) => s.kind === "stage").map((s) => s.stage);
  assert.deepEqual(stageNames.slice(-2), ["saving", "done"]);
  assert.deepEqual(order, ["side-effect"]);
  const donePreview = stages.find((s) => s.kind === "path" && s.path === "right" && s.status === "done") as unknown as { preview: { totalDollars: number; lineItemCount: number } };
  assert.equal(donePreview.preview.totalDollars, 1700);
  assert.equal(donePreview.preview.lineItemCount, 2);
  assert.ok(progress.every((p) => typeof p.id === "string"), "every progress part carries an id so it reconciles in place");
});

test("a generation failure becomes an in-stream error part with the mapped message and fires onError once", async () => {
  let errors = 0;
  const res = await respondWithEstimatorGeneration({
    ...baseParams,
    sideEffectPolicy: "best_effort",
    onError: () => {
      errors += 1;
    },
    generate: async () => {
      throw new Error("gateway down");
    },
  });
  const parts = await readSse(res);
  const errorPart = parts.find((p) => p.type === "error");
  assert.equal(errorPart?.errorText, "mapped:gateway down");
  assert.equal(errors, 1);
});

test("a required side effect that is not configured is refused before any stream opens", async () => {
  await assert.rejects(
    respondWithEstimatorGeneration({ ...baseParams, sideEffectPolicy: "required" }),
    /required estimator side effect is not configured/,
  );
});
