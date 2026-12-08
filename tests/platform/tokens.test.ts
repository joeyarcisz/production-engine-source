/**
 * lib/tokens.ts, 64-hex public-surface tokens (launch-plan convention #4:
 * public surfaces are token rows; the tenant is resolved FROM the token).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { generatePublicToken, isPublicToken } from "../../lib/tokens";

describe("public tokens", () => {
  test("generates 64-char lowercase hex", () => {
    const token = generatePublicToken();
    assert.match(token, /^[0-9a-f]{64}$/);
  });

  test("tokens are unique across calls", () => {
    const seen = new Set(Array.from({ length: 50 }, () => generatePublicToken()));
    assert.equal(seen.size, 50);
  });

  test("isPublicToken validates shape", () => {
    assert.equal(isPublicToken(generatePublicToken()), true);
    assert.equal(isPublicToken("a".repeat(64)), true);
    assert.equal(isPublicToken("A".repeat(64)), false, "uppercase rejected");
    assert.equal(isPublicToken("a".repeat(63)), false, "too short");
    assert.equal(isPublicToken("z".repeat(64)), false, "non-hex rejected");
    assert.equal(isPublicToken(""), false);
  });
});
