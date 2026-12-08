import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { EstimateIntegrityError } from "../../lib/estimate-integrity";
import { withRefusalUsage } from "../../lib/estimator-generate";

const spent = { inputTokens: 900, outputTokens: 100, totalTokens: 1000 };

describe("withRefusalUsage", () => {
  test("a refused estimate carries the tokens already spent", () => {
    const refusal = new EstimateIntegrityError({
      blockingReasons: ["anchor_claim_honesty: stale total"],
    } as unknown as ConstructorParameters<typeof EstimateIntegrityError>[0]);
    assert.throws(
      () => withRefusalUsage(spent, () => { throw refusal; }),
      (error: unknown) =>
        error === refusal && (error as EstimateIntegrityError).usage === spent,
    );
  });

  test("other errors pass through untouched and a pass returns the result", () => {
    const other = new Error("network");
    assert.throws(() => withRefusalUsage(spent, () => { throw other; }), (e: unknown) => e === other && !("usage" in (e as object)));
    assert.equal(withRefusalUsage(spent, () => 7), 7);
  });
});
