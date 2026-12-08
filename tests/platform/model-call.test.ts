/**
 * The model-call contract (C3). Proves the reusable loop: a valid object passes
 * on the first try; an off-contract object triggers a bounded repair that
 * succeeds and is marked `repaired`; exhausting the repairs throws
 * ModelCallError carrying the diagnostics receipt (so callers can degrade to
 * manual review rather than persist garbage).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";

import { runStructuredModelCall, ModelCallError, type StructuredGenerator } from "../../lib/ai/model-call";

const schema = z.object({ n: z.number().int() });

describe("model-call contract", () => {
  test("valid object passes on the first attempt (no repair)", async () => {
    const generate: StructuredGenerator = async () => ({ object: { n: 3 } });
    const { data, diagnostics } = await runStructuredModelCall({
      name: "t.ok",
      schema,
      model: "test-model",
      prompt: "p",
      generate,
    });
    assert.equal(data.n, 3);
    assert.equal(diagnostics.attempts, 1);
    assert.equal(diagnostics.repaired, false);
    assert.equal(diagnostics.ok, true);
    assert.deepEqual(diagnostics.validationErrors, []);
  });

  test("off-contract object repairs on a later attempt and is flagged", async () => {
    let call = 0;
    const seen: (string | undefined)[] = [];
    const generate: StructuredGenerator = async ({ repairNote }) => {
      seen.push(repairNote);
      call += 1;
      return call === 1 ? { object: { n: "nope" } } : { object: { n: 7 } };
    };
    const { data, diagnostics } = await runStructuredModelCall({
      name: "t.repair",
      schema,
      model: "test-model",
      prompt: "p",
      generate,
    });
    assert.equal(data.n, 7);
    assert.equal(diagnostics.attempts, 2);
    assert.equal(diagnostics.repaired, true);
    assert.equal(diagnostics.validationErrors.length, 1);
    // First attempt has no repair note; the second carries the prior failure.
    assert.equal(seen[0], undefined);
    assert.match(seen[1] ?? "", /rejected/);
  });

  test("a thrown generator error counts as a failed attempt and is retried", async () => {
    let call = 0;
    const generate: StructuredGenerator = async () => {
      call += 1;
      if (call === 1) throw new Error("gateway blip");
      return { object: { n: 1 } };
    };
    const { diagnostics } = await runStructuredModelCall({
      name: "t.throw",
      schema,
      model: "m",
      prompt: "p",
      generate,
    });
    assert.equal(diagnostics.attempts, 2);
    assert.match(diagnostics.validationErrors[0], /gateway blip/);
  });

  test("exhausting repairs throws ModelCallError with the diagnostics receipt", async () => {
    const generate: StructuredGenerator = async () => ({ object: { n: "always bad" } });
    await assert.rejects(
      runStructuredModelCall({ name: "t.fail", schema, model: "m", prompt: "p", maxRepairAttempts: 1, generate }),
      (err: unknown) => {
        assert.ok(err instanceof ModelCallError);
        assert.equal(err.diagnostics.ok, false);
        assert.equal(err.diagnostics.attempts, 2); // 1 + 1 repair
        assert.equal(err.diagnostics.name, "t.fail");
        assert.ok(err.diagnostics.validationErrors.length >= 2);
        return true;
      }
    );
  });
});
