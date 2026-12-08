import assert from "node:assert/strict";
import test from "node:test";
import { missingSelectors } from "../scripts/check-built-css.mjs";

test("flags a new selector even when its class already exists as a utility", () => {
  // The #539 shape: the stale sheet has `.bg-white` as a Tailwind utility, so a
  // class-name check passes; only the new selector combination is missing.
  const source = ".admin-paper button.bg-steel, .admin-paper button.bg-white { color: #f6f1e7; }";
  const stale = ".bg-white{background:#fff}.admin-paper button.bg-steel{color:#f6f1e7}";
  assert.deepEqual(missingSelectors(source, stale), [".admin-paper button.bg-white"]);
});

test("treats the minifier's rewrites as the same selector", () => {
  const source = `
    .ledger tbody tr:nth-child(even) { color: red; }
    .card-band > summary::after { content: "+"; }
    .admin-paper tbody tr[class*="hover:bg-"]:hover { color: red; }
  `;
  const built =
    ".ledger tbody tr:nth-child(2n){color:red}.card-band>summary:after{content:\"+\"}" +
    ".admin-paper tbody tr[class*=hover\\:bg-]:hover{color:red}";
  assert.deepEqual(missingSelectors(source, built), []);
});

test("matches whole selectors only, and ignores keyframe steps", () => {
  const source = ".b { color: red; } @keyframes pulse { from { opacity: 0; } to { opacity: 1; } }";
  assert.deepEqual(missingSelectors(source, ".a .b{color:red}:is(.a,.b){color:red}"), [".b"]);
  assert.deepEqual(missingSelectors(source, "@layer components{.a,.b{color:red}}"), []);
});
