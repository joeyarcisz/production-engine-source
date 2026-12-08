/**
 * Guards the unit-shard dealer (scripts/test-shard-assign.mjs): every file in
 * exactly one shard, deterministic, unknown files weigh the median, no timings
 * means the old round-robin, and packing balances skewed weights.
 */
import { strict as assert } from "node:assert";
import test, { describe } from "node:test";
import { assignShards } from "../../scripts/test-shard-assign.mjs";

type Assign = (
  files: string[],
  timings: Record<string, number> | null,
  total: number,
  overhead?: number,
) => string[][];
const assign = assignShards as Assign;

const names = Array.from({ length: 40 }, (_, i) => `tests/f${String(i).padStart(2, "0")}.test.ts`);
const weights = Object.fromEntries(names.map((f, i) => [f, (i % 7) + 1 + (i % 3) * 5]));
const load = (shard: string[], t: Record<string, number>) => shard.reduce((n, f) => n + t[f], 0);

describe("assignShards", () => {
  test("every file lands in exactly one shard and the union is the input", () => {
    const shards = assign(names, weights, 4);
    assert.equal(shards.length, 4);
    const all = shards.flat();
    assert.equal(all.length, names.length);
    assert.deepEqual([...all].sort(), [...names].sort());
  });

  test("is deterministic and ignores input order", () => {
    const a = assign(names, weights, 4);
    const b = assign([...names].reverse(), weights, 4);
    assert.deepEqual(a, b);
  });

  test("a file missing from the timings weighs the median of the known ones", () => {
    const files = ["a", "b", "c", "new"];
    const t = { a: 1, b: 10, c: 100 };
    // median 10: weights c=100, b=10, new=10, a=1. new ties b by weight, path order puts b first.
    const shards = assign(files, t, 2);
    assert.deepEqual(shards, [["c"], ["b", "new", "a"]]);
  });

  test("with no known timings every file weighs 1 and ties go to the lowest shard", () => {
    assert.deepEqual(assign(["a", "b", "c"], {}, 2), [["a", "c"], ["b"]]);
  });

  test("a per-file overhead keeps many tiny files from piling onto one shard", () => {
    // One 10s file and ten files with no measured time. Without overhead the
    // ten free files all go to the lighter shard; with 1s each they split.
    const files = ["big", ...Array.from({ length: 10 }, (_, i) => `tiny${i}`)];
    const t = Object.fromEntries(files.map((f) => [f, f === "big" ? 10 : 0]));
    assert.deepEqual(assign(files, t, 2)[0], ["big"]);
    const withOverhead = assign(files, t, 2, 1);
    assert.equal(withOverhead[0].length, 1);
    assert.equal(withOverhead[1].length, 10);
    const t2 = Object.fromEntries(files.map((f) => [f, f === "big" ? 4 : 0]));
    const split = assign(files, t2, 2, 1).map((s) => s.length);
    assert.deepEqual(split, [4, 7]);
  });

  test("without timings it deals sorted files round-robin", () => {
    const sorted = [...names].sort();
    const expected = [0, 1, 2, 3].map((s) => sorted.filter((_, i) => i % 4 === s));
    assert.deepEqual(assign([...names].reverse(), null, 4), expected);
  });

  test("balances skewed synthetic weights far better than round-robin", () => {
    const skew: Record<string, number> = {};
    // Round-robin on sorted names puts every heavy file on shard 0.
    names.forEach((f, i) => {
      skew[f] = i % 4 === 0 ? 60 : 3;
    });
    const packed = assign(names, skew, 4).map((s) => load(s, skew));
    const robin = assign(names, null, 4).map((s) => load(s, skew));
    const ratio = (l: number[]) => Math.max(...l) / Math.min(...l);
    assert.ok(ratio(packed) <= 1.25, `packed ratio ${ratio(packed)}`);
    assert.ok(ratio(robin) > 2, `round-robin ratio ${ratio(robin)}`);
  });
});
