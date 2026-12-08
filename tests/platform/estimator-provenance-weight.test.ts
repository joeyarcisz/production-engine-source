import test from "node:test";
import assert from "node:assert/strict";
import {
  applyProvenanceWeight,
  type CandidateChunk,
} from "../../lib/estimator-boost";

const candidate = (
  id: string,
  provenance: Pick<CandidateChunk, "sourceClass" | "documentType"> = {},
): CandidateChunk => ({
  id,
  score: 1,
  taxonomy: {},
  ...provenance,
});

test("control contract provenance outranks generic prose at an equal score", () => {
  const result = applyProvenanceWeight([
    candidate("generic", { documentType: "source_note" }),
    candidate("control", { documentType: "estimator_control_contract" }),
  ]);

  assert.deepEqual(
    result.map(({ id, score }) => ({ id, score })),
    [
      { id: "control", score: 1.2 },
      { id: "generic", score: 1 },
    ],
  );
});

test("unmatched provenance keeps factor 1 and stable relative order", () => {
  const result = applyProvenanceWeight([
    candidate("source-note", { sourceClass: null, documentType: "source_note" }),
    candidate("null-provenance", { sourceClass: null, documentType: null }),
  ]);

  assert.deepEqual(
    result.map(({ id, score }) => ({ id, score })),
    [
      { id: "source-note", score: 1 },
      { id: "null-provenance", score: 1 },
    ],
  );
});

test("matched source class takes precedence over document type", () => {
  const result = applyProvenanceWeight([
    candidate("document-only", {
      sourceClass: null,
      documentType: "estimator_validation_checklist",
    }),
    candidate("source-class", {
      sourceClass: "curated_bid_strategy",
      documentType: "estimator_validation_checklist",
    }),
  ]);

  assert.deepEqual(
    result.map(({ id, score }) => ({ id, score })),
    [
      { id: "source-class", score: 1.2 },
      { id: "document-only", score: 1.15 },
    ],
  );
});

test("weighting is deterministic and preserves genuinely tied order", () => {
  const input = [
    candidate("first-tie", { documentType: "estimator_signal_matrix" }),
    candidate("second-tie", { documentType: "estimator_signal_matrix" }),
    candidate("generic", { documentType: "source_note" }),
  ];

  const firstRun = applyProvenanceWeight(input);
  const secondRun = applyProvenanceWeight(input);

  assert.deepEqual(secondRun, firstRun);
  assert.deepEqual(
    firstRun.map(({ id, score }) => ({ id, score })),
    [
      { id: "first-tie", score: 1.15 },
      { id: "second-tie", score: 1.15 },
      { id: "generic", score: 1 },
    ],
  );
});
