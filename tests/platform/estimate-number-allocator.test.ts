/**
 * The estimate-number allocator: one implementation, and the two bugs the
 * copies of it carried.
 *
 * There were three allocators. `app/api/estimates/route.ts` had the good one --
 * the 2026-05-18 P1-9 audit wrapped it in a transaction-scoped advisory lock --
 * and `app/api/estimates/[id]/duplicate/route.ts` and
 * `lib/scope-estimate-generation.ts` each had a hand-copied version with no
 * lock. A concurrency fix that exists in one copy of three is not a fix.
 *
 * This file covers the parts that are pure functions of the number set. The
 * lock itself needs parallel connections and is proved separately, against a
 * real Postgres, in estimate-number-concurrency.integration.test.ts.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  ESTIMATE_NUMBER_PAD,
  __testables,
} from "../../lib/estimate-number";

const { highestAllocated } = __testables;
const REPO_ROOT = process.cwd();
const PREFIX = "NFP-2026-";

/**
 * The allocator documents the lock in prose, so an assertion over the raw text
 * passes on the explanation rather than on the code. Strip comments first --
 * the same helper tests/platform/change-orders.test.ts and
 * purchase-orders-wiring.test.ts use.
 */
function codeOnly(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

describe("the next number", () => {
  test("an empty namespace starts at 1", () => {
    assert.equal(highestAllocated([], PREFIX), 0);
  });

  test("counts up through a normal sequence", () => {
    assert.equal(
      highestAllocated(
        ["NFP-2026-001", "NFP-2026-002", "NFP-2026-003"],
        PREFIX,
      ),
      3,
    );
  });

  test("padding does not decide the value", () => {
    // Rows written before and after a padding change coexist. 42 is 42.
    assert.equal(highestAllocated(["NFP-2026-0042", "NFP-2026-041"], PREFIX), 42);
  });
});

describe("bug 1: the string sort that broke at 1000", () => {
  /**
   * The shape all three copies had:
   *
   *   orderBy: { estimateNumber: "desc" }, take the first, parseInt, add one.
   *
   * `estimateNumber` is a String column, so "desc" is a LEXICAL sort and
   * "NFP-2026-999" sorts above "NFP-2026-1000". Reproduced here so the
   * assertion below is measuring the real thing rather than a story about it.
   */
  function preFixNextNumber(numbers: readonly string[], prefix: string): number {
    const latest = [...numbers].sort().reverse()[0];
    if (!latest) return 1;
    const current = parseInt(latest.replace(prefix, ""), 10);
    return Number.isFinite(current) ? current + 1 : 1;
  }

  const PAST_999 = [
    "NFP-2026-998",
    "NFP-2026-999",
    "NFP-2026-1000",
    "NFP-2026-1001",
  ];

  test("the old allocator hands back a number that is already taken", () => {
    // It reads 999 as the latest forever, so every create computes 1000 --
    // which exists. The first one 500s on @@unique([tenantId, estimateNumber])
    // and so does every one after it. Numbering stops working for that tenant
    // for the rest of the year.
    assert.equal(preFixNextNumber(PAST_999, PREFIX), 1000);
    assert.ok(
      PAST_999.includes(`${PREFIX}1000`),
      "the number the old allocator returns is one it can already see",
    );
  });

  test("the shared allocator counts past 999", () => {
    assert.equal(highestAllocated(PAST_999, PREFIX), 1001);
  });

  test("and the two disagree, which is the whole point", () => {
    assert.notEqual(
      preFixNextNumber(PAST_999, PREFIX),
      highestAllocated(PAST_999, PREFIX) + 1,
    );
  });
});

describe("bug 2: the malformed row that minted NFP-2026-NaN", () => {
  /**
   * lib/scope-estimate-generation.ts had no `Number.isFinite` guard:
   *
   *   parseInt("NFP-2026-DRAFT".replace(prefix, ""), 10)  ->  NaN
   *   NaN + 1                                             ->  NaN
   *   String(NaN).padStart(3, "0")                        ->  "NaN"
   *
   * One imported or hand-edited row with a non-numeric suffix and the bridge
   * writes "NFP-2026-NaN", then keeps writing it until the unique constraint
   * starts throwing.
   */
  test("a non-numeric suffix cannot decide the next number", () => {
    assert.equal(
      highestAllocated(["NFP-2026-DRAFT", "NFP-2026-007"], PREFIX),
      7,
      "the malformed row is skipped; the real sequence still advances",
    );
  });

  test("a namespace that is entirely malformed still allocates a real number", () => {
    assert.equal(highestAllocated(["NFP-2026-DRAFT"], PREFIX), 0);
  });

  test("nulls are skipped (estimateNumber is nullable in the PE schema)", () => {
    assert.equal(highestAllocated([null, "NFP-2026-004", null], PREFIX), 4);
  });

  test("the produced value is always a padded integer", () => {
    for (const set of [
      [],
      ["NFP-2026-DRAFT"],
      [null],
      ["NFP-2026-999", "NFP-2026-1000"],
    ]) {
      const next = String(highestAllocated(set, PREFIX) + 1).padStart(
        ESTIMATE_NUMBER_PAD,
        "0",
      );
      assert.match(next, /^\d+$/, `"${next}" is not a number`);
      assert.ok(next.length >= ESTIMATE_NUMBER_PAD);
    }
  });
});

// ─────────────────────────────────────────────────────────────
// The generalizing half: there is only one allocator
// ─────────────────────────────────────────────────────────────

describe("no file mints its own estimate number", () => {
  function sources(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(path.join(REPO_ROOT, dir))) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const rel = path.join(dir, entry);
      if (statSync(path.join(REPO_ROOT, rel)).isDirectory()) sources(rel, out);
      else if (/\.tsx?$/.test(rel)) out.push(rel);
    }
    return out;
  }

  // lib/estimate-number.ts is the sanctioned allocator, and
  // lib/sequence-number.ts is the sanctioned home of the lock statement it
  // calls. Every other file that touches estimateNumber is an offender.
  const ALLOWED = new Set([
    path.join("lib", "estimate-number.ts"),
    path.join("lib", "sequence-number.ts"),
  ]);

  test("every estimateNumber write comes from lib/estimate-number.ts", () => {
    // The pattern that defined all three hand-copied allocators: read the
    // latest estimateNumber ordered by the estimateNumber STRING. Finding it
    // anywhere outside the shared module means a fourth copy has appeared, and
    // it will have both bugs above, because every copy so far did.
    const offenders: string[] = [];
    for (const file of [...sources("app"), ...sources("lib")]) {
      if (ALLOWED.has(file)) continue;
      const source = readFileSync(path.join(REPO_ROOT, file), "utf8");
      if (!source.includes("estimateNumber")) continue;
      if (/orderBy:\s*\{\s*estimateNumber:/.test(source)) {
        offenders.push(`${file}: orders by the estimateNumber string`);
      }
      if (/pg_advisory_xact_lock/.test(source)) {
        offenders.push(`${file}: takes the numbering lock itself`);
      }
    }
    assert.deepEqual(
      offenders,
      [],
      "allocate through generateEstimateNumberInTx (lib/estimate-number.ts) instead",
    );
  });

  test("the allocator still takes the lock, and only one module holds the SQL", () => {
    // The statement moved to lib/sequence-number.ts, shared with the PO and
    // change-order allocators. The KEY did not move: it belongs with the unique
    // index it protects. Assert against CODE, not raw text: this module still
    // explains the lock in prose, so a raw-text match would keep passing after
    // the call itself was deleted, which is precisely the silent removal these
    // assertions exist to catch.
    const code = codeOnly(
      readFileSync(path.join(REPO_ROOT, "lib", "estimate-number.ts"), "utf8"),
    );
    assert.match(
      code,
      /takeAdvisoryTransactionLock\(\s*tx,/,
      "the estimate allocator must still take the numbering lock, on its own tx",
    );
    // Per tenant AND per prefix. A prefix-only key serializes every tenant on
    // the default "EST" prefix against every other tenant.
    assert.match(code, /estimate_number:\$\{tenantId\}:\$\{prefix\}/);
    assert.doesNotMatch(code, /pg_advisory_xact_lock/);

    assert.match(
      readFileSync(path.join(REPO_ROOT, "lib", "sequence-number.ts"), "utf8"),
      /pg_advisory_xact_lock/,
      "lib/sequence-number.ts is the one place the numbering lock is issued",
    );
  });

  test("all three creation paths call the shared allocator", () => {
    for (const file of [
      "app/api/estimates/route.ts",
      "lib/estimate-duplicate.ts",
      "lib/scope-estimate-generation.ts",
    ]) {
      const source = readFileSync(path.join(REPO_ROOT, file), "utf8");
      assert.match(
        source,
        /generateEstimateNumberInTx\(\s*tx\s*,/,
        `${file} must allocate through the shared, locked allocator, inside its own transaction`,
      );
    }
  });
});
