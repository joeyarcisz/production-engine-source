/**
 * A public route rejects a malformed token before it touches the database, so
 * nobody can probe the tables with garbage. That check has to accept what the
 * minter actually produces, and for cinematography plans it did not.
 *
 * `resolveCinematographyPlanToken` gated on `isPublicToken`, which matches the
 * 64 lowercase hex characters `generatePublicToken` mints. But the plan's
 * share column is written by `generateShareToken`, which is 32 base64url
 * characters. No real token could ever pass. The Share Link button in the
 * cinematography panel produced a link, the producer copied it and sent it,
 * and every recipient got a 404.
 *
 * Two kinds of guard here: each generator still satisfies its own checker, and
 * no resolver reading a `shareToken` column reaches for the 64-hex gate again.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { generatePublicToken, isPublicToken } from "../../lib/tokens";
import { generateShareToken, isShareToken } from "../../lib/share-tokens";

const PUBLIC_TOKENS = readFileSync("lib/public-tokens.ts", "utf8");

test("each token generator satisfies the checker written for it", () => {
  for (let i = 0; i < 200; i++) {
    assert.ok(
      isShareToken(generateShareToken()),
      "generateShareToken produced a value isShareToken rejects",
    );
    assert.ok(
      isPublicToken(generatePublicToken()),
      "generatePublicToken produced a value isPublicToken rejects",
    );
  }
});

test("a share token cannot pass the 64-hex gate", () => {
  // Not a wish, a fact about the two formats, and the whole reason the gates
  // are not interchangeable. If this ever passes, the formats have converged
  // and the guard below is no longer load-bearing.
  assert.equal(isPublicToken(generateShareToken()), false);
});

test("both checkers still reject obvious garbage", () => {
  for (const bad of ["", " ", "../../etc/passwd", "a", "%20", "x".repeat(500)]) {
    assert.equal(isPublicToken(bad), false, `isPublicToken accepted ${bad}`);
    assert.equal(isShareToken(bad), false, `isShareToken accepted ${bad}`);
  }
});

/** Each `export async function resolve...` body in lib/public-tokens.ts. */
function resolverBodies(): { name: string; body: string }[] {
  const parts = PUBLIC_TOKENS.split(/(?=export async function resolve)/).filter(
    (p) => p.startsWith("export async function resolve"),
  );
  assert.ok(
    parts.length >= 15,
    `parsed only ${parts.length} resolvers; the parse broke and the guard ` +
      "below would pass vacuously",
  );
  return parts.map((body) => ({
    name: body.slice("export async function ".length).split(/[(<\s]/)[0],
    body,
  }));
}

test("no resolver reading a shareToken column gates on the 64-hex shape", () => {
  const wrong = resolverBodies()
    .filter((r) => /shareToken:/.test(r.body))
    .filter((r) => /isPublicToken\(/.test(r.body))
    .map((r) => r.name);

  assert.deepEqual(
    wrong,
    [],
    `${wrong.join(", ")} looks up a shareToken column but gates on ` +
      "isPublicToken, which only matches generatePublicToken's 64 hex " +
      "characters. Every link that route serves would answer 404. Use " +
      "isShareToken.",
  );
});

test("the cinematography plan resolver checks the shape its minter produces", () => {
  const resolver = resolverBodies().find(
    (r) => r.name === "resolveCinematographyPlanToken",
  );
  assert.ok(resolver, "resolveCinematographyPlanToken is gone");
  assert.match(resolver!.body, /isShareToken\(token\)/);
});
