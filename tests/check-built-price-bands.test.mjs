import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { findBandKeys, readBandKeys } from "../scripts/check-built-price-bands.mjs";

test("readBandKeys parses the 14 keys from the real calibration data", () => {
  const source = readFileSync("lib/estimator-calibration-data.ts", "utf8");
  const keys = readBandKeys(source);
  assert.equal(keys.length, 14);
  assert.ok(keys.includes("commercial_production"));
});

test("findBandKeys finds a key present in a sample string", () => {
  assert.deepEqual(findBandKeys('const a = "commercial_production";', ["commercial_production", "drone_aerial"]), [
    "commercial_production",
  ]);
});

test("findBandKeys returns [] for a clean string", () => {
  assert.deepEqual(findBandKeys("const a = 1;", ["commercial_production", "drone_aerial"]), []);
});

function run(args) {
  try {
    const stdout = execFileSync("node", ["scripts/check-built-price-bands.mjs", ...args], { encoding: "utf8" });
    return { status: 0, stdout };
  } catch (error) {
    return { status: error.status, stdout: error.stdout, stderr: error.stderr };
  }
}

test("exits 0 for a clean static dir and 1 for a leaking one", () => {
  const dir = mkdtempSync(join(tmpdir(), "check-built-price-bands-"));
  try {
    writeFileSync(join(dir, "clean.js"), "console.log('nothing here');");
    writeFileSync(join(dir, "leak.js"), "var kind = 'commercial_production';");
    const result = run(["--static-dir", dir]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /leak\.js/);
    assert.match(result.stderr, /commercial_production/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("exits 0 when no static file leaks a key", () => {
  const dir = mkdtempSync(join(tmpdir(), "check-built-price-bands-clean-"));
  try {
    writeFileSync(join(dir, "clean.js"), "console.log('nothing here');");
    const result = run(["--static-dir", dir]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /No price band keys in 1 built browser files\./);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("exits 2 when the static dir is missing", () => {
  const result = run(["--static-dir", join(tmpdir(), "check-built-price-bands-missing-dir")]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /run next build first/);
});
