/**
 * Joey, 2026-09-23: JEV runs first wherever the system spends on an AI model.
 * Each file below asks JEV before its first model call (placement reviewed
 * by hand; this test guards presence and that no new call site goes unplaced). The exceptions
 * list says why the rest do not, so a new AI call site has to be placed in
 * one list or the other on purpose.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const JEV_FIRST: Record<string, RegExp> = {
  "app/api/admin/cinematography-ask/route.ts": /gateRequestWithJev/,
  "app/api/production/projects/[id]/cinematography/chat/route.ts": /gateRequestWithJev/,
  "app/api/scope-engine/briefs/[id]/generate/route.ts": /gateRequestWithJev/,
  "app/api/app/guide/ask/route.ts": /gateRequestWithJev/,
  "lib/assistant-action.ts": /gateRequestWithJev/,
  "lib/assistant-script.ts": /gateRequestWithJev/,
  "lib/project-assistant-chat.ts": /gateRequestWithJev/,
  "lib/opportunity-ai.ts": /gateRequestWithJev/,
  "lib/treatment-agent.ts": /gateRequestWithJev/,
  "lib/scope-packet-generation.ts": /gateRequestWithJev/,
  "lib/intake-document-extraction.ts": /gateRequestWithJev/,
  "lib/intake/pipeline.ts": /gateRequestWithJev/,
  "lib/estimator-generate.ts": /params\.gateBrief/,
  "lib/parse-brief.ts": /reviewScopeWithJev/,
  "lib/scope-estimate-generation.ts": /reviewScopeWithJev/,
};

const EXCEPTIONS: Record<string, string> = {
  "lib/document-intake.ts": "the model reads the raw image or PDF; there is no text for JEV before it",
  "lib/receipt-extraction.ts": "the model reads the raw receipt photo or PDF; there is no text for JEV before it",
  "lib/intake/extract.ts": "the model reads the raw upload; lib/intake/pipeline.ts gates the extracted text",
  "lib/estimator-budget-guard.ts": "repairs the estimator's own output, after the JEV brief gate",
  "lib/estimator-tool-repair.ts": "repairs a malformed tool call, not a user request",
  "lib/estimator-kb.ts": "embeddings for retrieval; the judgments on top are JEV (lib/jev-retrieval.ts)",
  "lib/production-documents-kb.ts": "embeddings only",
  "lib/production-rates-kb.ts": "embeddings only",
  "lib/scope-intelligence-kb.ts": "embeddings only",
  "lib/ai/model-call.ts": "the shared structured-call helper; its callers are gated",
};

const MODEL_CALL = /\b(generateText|streamText|generateObject|streamObject|embed|embedMany)\(/;

test("every file that calls a model is JEV-first or a named exception", () => {
  const files = execSync("git ls-files lib app", { encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.(ts|tsx)$/.test(f) && MODEL_CALL.test(readFileSync(f, "utf8")));
  const unplaced = files.filter((f) => !(f in JEV_FIRST) && !(f in EXCEPTIONS));
  assert.deepEqual(unplaced, [], "a new model call site must ask JEV first, or be listed as an exception with a reason");
});

test("each JEV-first file still asks JEV", () => {
  // Presence only: the placement before the model call was reviewed by hand
  // when each gate was wired, and each gate's behavior has its own tests.
  for (const [file, marker] of Object.entries(JEV_FIRST)) {
    assert.match(readFileSync(file, "utf8"), marker, `${file} no longer asks JEV`);
  }
});
