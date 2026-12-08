/**
 * A failed repair pass must not throw away what the first pass found.
 *
 * Document intake runs the extractor twice: pass one, then a repair pass fed
 * the validation errors. The loop returned pass two whatever it contained
 * (`validationErrors.length === 0 || attempt === 2`) and kept nothing from
 * pass one. So when pass one extracted a good client name, a good contact, and
 * one field whose quote did not check out, and the repair then threw, the
 * producer got the bare fallback: the review panel had nothing to apply even
 * though the client name was sitting there a moment earlier.
 *
 * NO MODEL CALL HAPPENS HERE. The extractor's one model call is injected, and
 * these fixtures are recorded shapes.
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  chooseBestPartialExtraction,
  runDocumentIntakeExtraction,
  type ExtractedDocumentArtifact,
  type IntakeExtractionOutput,
  type IntakeFieldDraft,
} from "../../lib/intake-document-extraction";

const DOC_TEXT = [
  "Client: Acme Robotics",
  "Project: Summer launch film, two shoot days in Chicago.",
  "Primary contact: Dana Reyes, dana@acme.example",
  "Budget: we are working to roughly 45000 dollars all in.",
].join("\n");

function document(): ExtractedDocumentArtifact {
  return {
    id: "doc-1",
    filename: "client-email.txt",
    mimeType: "text/plain",
    sizeBytes: DOC_TEXT.length,
    sourceHash: "hash-1",
    text: DOC_TEXT,
    tables: [],
    sections: [],
    qualityWarnings: [],
    extractionStatus: "extracted",
    metadata: {},
    observations: [],
  };
}

function draft(overrides: Partial<IntakeFieldDraft>): IntakeFieldDraft {
  return {
    field: "clientName",
    value: "Acme Robotics",
    confidence: 0.95,
    sourceDocumentId: "doc-1",
    sourceFilename: "client-email.txt",
    quote: "Client: Acme Robotics",
    applyMode: "apply_to_empty",
    ...overrides,
  } as IntakeFieldDraft;
}

function output(fieldDrafts: IntakeFieldDraft[]): IntakeExtractionOutput {
  return {
    summary: "Client, contact, and budget details were found.",
    fieldDrafts,
    parsedBrief: {} as IntakeExtractionOutput["parsedBrief"],
    conflicts: [],
  };
}

/** Pass one: two good drafts plus one whose quote does not carry its number. */
const FIRST_PASS = output([
  draft({}),
  draft({
    field: "primaryContactName",
    value: "Dana Reyes",
    quote: "Primary contact: Dana Reyes, dana@acme.example",
  }),
  draft({
    field: "budgetRangeMin",
    value: 45000,
    confidence: 0.9,
    // The quote is real text from the document but does not contain 45000,
    // which is what validateDraftEvidence rejects.
    quote: "Project: Summer launch film, two shoot days in Chicago.",
  }),
]);

test("a repair pass that throws keeps the fields the first pass found", async () => {
  let calls = 0;
  const result = await runDocumentIntakeExtraction({
    documents: [document()],
    currentFields: {},
    generate: async () => {
      calls += 1;
      if (calls === 1) {
        return { object: FIRST_PASS, usage: { inputTokens: 100, outputTokens: 50 } };
      }
      throw new Error("No object generated: response did not match schema.");
    },
  });

  assert.equal(calls, 2, "the repair pass must still be attempted");

  const fields = result.output.fieldDrafts.map((d) => d.field);
  assert.ok(
    fields.includes("clientName"),
    "the client name pass one extracted must survive the failed repair",
  );
  assert.ok(fields.includes("primaryContactName"));
  assert.equal(
    result.output.fieldDrafts.find((d) => d.field === "clientName")?.value,
    "Acme Robotics",
  );

  // The one field that failed validation is kept but demoted, not applied.
  const budget = result.output.fieldDrafts.find((d) => d.field === "budgetRangeMin");
  assert.ok(budget, "a field with a bad quote is still shown for manual review");
  assert.equal(budget?.applyMode, "manual_only");
  assert.ok(budget!.confidence <= 0.49);

  assert.ok(
    result.validationErrors.some((e) => e.includes("budgetRangeMin")),
    "the producer still sees why that field was demoted",
  );
  assert.ok(
    result.validationErrors.some((e) => e.includes("No object generated")),
    "and that the repair itself failed",
  );
  assert.equal(result.failedAttempts.length, 2);
});

test("a repair pass that comes back worse does not replace a better first pass", async () => {
  const thinSecondPass = output([
    draft({
      field: "clientName",
      value: "Acme",
      quote: "nowhere in the document",
    }),
  ]);

  const result = await runDocumentIntakeExtraction({
    documents: [document()],
    currentFields: {},
    generate: (() => {
      let calls = 0;
      return async () => {
        calls += 1;
        return {
          object: calls === 1 ? FIRST_PASS : thinSecondPass,
          usage: { inputTokens: 100, outputTokens: 50 },
        };
      };
    })(),
  });

  const fields = result.output.fieldDrafts.map((d) => d.field);
  assert.ok(
    fields.includes("primaryContactName"),
    "the richer pass wins: pass two dropped the contact entirely",
  );
});

test("a clean repair pass still wins outright", async () => {
  const cleanSecondPass = output([
    draft({}),
    draft({
      field: "primaryContactName",
      value: "Dana Reyes",
      quote: "Primary contact: Dana Reyes, dana@acme.example",
    }),
  ]);

  const result = await runDocumentIntakeExtraction({
    documents: [document()],
    currentFields: {},
    generate: (() => {
      let calls = 0;
      return async () => {
        calls += 1;
        return {
          object: calls === 1 ? FIRST_PASS : cleanSecondPass,
          usage: { inputTokens: 100, outputTokens: 50 },
        };
      };
    })(),
  });

  assert.deepEqual(result.validationErrors, []);
  assert.ok(
    !result.output.fieldDrafts.some((d) => d.field === "budgetRangeMin"),
    "the repaired pass is used as-is, not merged with the rejected one",
  );
});

test("chooseBestPartialExtraction prefers more usable drafts, then fewer errors", () => {
  const one = { output: output([draft({})]), validationErrors: ["a", "b"] };
  const two = {
    output: output([draft({}), draft({ field: "agency", value: "Orbit" })]),
    validationErrors: ["a", "b", "c"],
  };
  assert.equal(chooseBestPartialExtraction(one, two), two, "more drafts wins");
  assert.equal(chooseBestPartialExtraction(two, one), two, "even when it has more errors");

  const fewerErrors = { output: output([draft({})]), validationErrors: ["a"] };
  assert.equal(
    chooseBestPartialExtraction(one, fewerErrors),
    fewerErrors,
    "on a tie, fewer validation errors wins",
  );
  assert.equal(chooseBestPartialExtraction(null, one), one);
});
