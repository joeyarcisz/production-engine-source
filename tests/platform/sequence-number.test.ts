/**
 * The shared advisory lock and the document-number reader.
 *
 * PE numbers estimates, purchase orders, and change orders, and for a while
 * each allocator carried its own copy of this reader and its own inline
 * advisory lock. That is the shape the 2026-05-18 P1-9 audit already found once
 * in the estimate allocators, where the lock existed in one copy of three. The
 * copies had started to differ again: one reader checked the prefix, two did
 * not, so both pieces moved to lib/sequence-number.ts and the proof moved
 * here.
 *
 * Everything below is a pure function of the number set or of the arguments
 * handed to the lock, so none of it needs a database. The lock's actual
 * serializing behavior needs two connections and is proved against a real
 * Postgres in estimate-number-concurrency.integration.test.ts,
 * purchase-order-number-concurrency.integration.test.ts, and
 * change-order-number-concurrency.integration.test.ts.
 *
 * The lock has since outgrown numbering: lib/client-invoice.ts numbers invoices
 * with it and lib/client-invoice-payment.ts serializes payment writes with it,
 * which is why it is named takeAdvisoryTransactionLock and not for sequences.
 * The last test in this file is the census that keeps the SQL in one module.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  highestAllocatedSequenceNumber,
  takeAdvisoryTransactionLock,
  type PrismaTransactionClient,
} from "../../lib/sequence-number";

const PREFIX = "X-";

const REPO_ROOT = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  "..",
  "..",
);

function read(relativePath: string) {
  return readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

/**
 * Every module in this story explains the lock in prose, quoting the statement
 * it no longer issues. An absence assertion over the raw text would pass on the
 * comment forever. Strip comments and assert against code only, the way
 * tests/platform/purchase-orders-wiring.test.ts does.
 */
function codeOnly(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

describe("highestAllocatedSequenceNumber", () => {
  test("an empty namespace is 0, so the first document is 1", () => {
    assert.equal(highestAllocatedSequenceNumber([], PREFIX), 0);
  });

  test("counts up through an ordinary sequence", () => {
    assert.equal(
      highestAllocatedSequenceNumber(["X-001", "X-002", "X-003"], PREFIX),
      3,
    );
  });

  test("padding does not decide the value", () => {
    // Rows written either side of a padding change coexist. 42 is 42.
    assert.equal(
      highestAllocatedSequenceNumber(["X-0042", "X-041"], PREFIX),
      42,
    );
  });

  test("THE LEXICAL BUG: it counts past the 999/1000 boundary", () => {
    // This case is the reason the function exists. Every document number in PE
    // is a String column, so `orderBy: { number: "desc" }` is a LEXICAL sort and
    // "X-999" sorts above "X-1000" forever. An allocator built on that sort
    // reads 999 as the latest on every subsequent create, mints 1000 again each
    // time, and every insert after the first collides on the unique index:
    // numbering stops working for that tenant or project permanently. With
    // three-digit padding the boundary is the 1000th document, not some
    // unreachable ceiling.
    const pastNineNineNine = ["X-998", "X-999", "X-1000", "X-1001"];
    assert.equal(highestAllocatedSequenceNumber(pastNineNineNine, PREFIX), 1001);
    // And the sort really does disagree, so the assertion above is measuring
    // the bug rather than describing it.
    assert.equal([...pastNineNineNine].sort().reverse()[0], "X-999");
  });

  test("a malformed suffix gets no vote, and the result is never NaN", () => {
    // Number("DRAFT") is NaN, NaN + 1 is NaN, and String(NaN).padStart(3, "0")
    // is the string "NaN". One hand-edited or imported row must not be able to
    // mint that and then keep minting it until the unique index throws.
    const messy = ["X-003", "X-DRAFT", "X-", "X-1.5", "X- 4"];
    const highest = highestAllocatedSequenceNumber(messy, PREFIX);
    assert.equal(highest, 3, "the real sequence still advances");
    assert.equal(Number.isNaN(highest), false);
    assert.match(String(highest + 1).padStart(3, "0"), /^\d+$/);
  });

  test("a namespace that is entirely malformed still allocates a real number", () => {
    assert.equal(highestAllocatedSequenceNumber(["X-DRAFT", "X-"], PREFIX), 0);
  });

  test("nulls are skipped (estimateNumber is nullable in the PE schema)", () => {
    assert.equal(
      highestAllocatedSequenceNumber([null, "X-004", null], PREFIX),
      4,
    );
  });

  test("a number outside the prefix is ignored entirely", () => {
    // The guard lib/estimate-number.ts's copy did not have. It got away with it
    // because its query pre-filters on the prefix; nothing here may rely on the
    // caller having done that. A change-order number that ended up in a PO
    // column, or a row left by a tenant that renumbered, must not drag this
    // sequence with it.
    assert.equal(
      highestAllocatedSequenceNumber(["CO-0042", "INV-9999", "X-005"], PREFIX),
      5,
    );
    assert.equal(highestAllocatedSequenceNumber(["CO-0042"], PREFIX), 0);
    // "XX-9" starts with "X" but not with "X-"; the whole prefix has to match.
    assert.equal(highestAllocatedSequenceNumber(["XX-9"], PREFIX), 0);
  });
});

describe("takeAdvisoryTransactionLock", () => {
  function recordingTx() {
    const calls: unknown[][] = [];
    const tx = {
      $executeRawUnsafe: (...args: unknown[]) => {
        calls.push(args);
        return Promise.resolve(1);
      },
    } as unknown as PrismaTransactionClient;
    return { tx, calls };
  }

  test("issues the transaction-scoped advisory lock, with the caller's key", async () => {
    const { tx, calls } = recordingTx();

    await takeAdvisoryTransactionLock(
      tx,
      "purchase_order_number:tenant-1:project-9",
    );

    assert.equal(calls.length, 1, "exactly one statement per call");
    assert.deepEqual(calls[0], [
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      "purchase_order_number:tenant-1:project-9",
    ]);
  });

  test("the lock is xact-scoped, not session-scoped", () => {
    const { tx, calls } = recordingTx();

    void takeAdvisoryTransactionLock(tx, "estimate_number:tenant-1:NFP-2026-");

    // pg_advisory_lock (no _xact_) is held until the SESSION ends or something
    // remembers to release it. On a pooled connection that leaks the lock to
    // whoever gets the connection next. The xact form releases on commit OR
    // rollback, with no release path to forget, which is the only reason every
    // caller of this lock is safe without cleanup code.
    const [statement] = calls[0] as [string, string];
    assert.match(statement, /pg_advisory_xact_lock/);
    assert.doesNotMatch(statement, /pg_advisory_lock\(/);
  });

  test("the key is passed as a bound parameter, not interpolated", () => {
    // The statement is $executeRawUnsafe, so a key spliced into the SQL string
    // would be an injection point reachable from tenant-configured data (the
    // estimate key carries TenantConfig.documentNumberPrefix). The key must
    // stay a $1 parameter.
    const { tx, calls } = recordingTx();

    void takeAdvisoryTransactionLock(tx, "estimate_number:tenant-1:NFP-2026-");

    const [statement, key] = calls[0] as [string, string];
    assert.match(statement, /\$1/);
    assert.doesNotMatch(statement, /tenant-1/);
    assert.equal(key, "estimate_number:tenant-1:NFP-2026-");
  });
});

/*
 * The census. Every caller goes through the primitive, and the statement lives
 * in exactly one module.
 *
 * The per-module suites already pin their own allocator
 * (estimate-number-allocator.test.ts, purchase-orders-wiring.test.ts,
 * change-orders.test.ts). What no per-module suite can see is a SIXTH inline
 * copy appearing in a file nobody thought to write a suite for, which is how
 * the original three hand-copied allocators drifted apart in the first place.
 */
describe("one module owns the advisory lock SQL", () => {
  const OWNER = path.join("lib", "sequence-number.ts");

  function sources(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(path.join(REPO_ROOT, dir))) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const rel = path.join(dir, entry);
      if (statSync(path.join(REPO_ROOT, rel)).isDirectory()) sources(rel, out);
      else if (/\.tsx?$/.test(rel)) out.push(rel);
    }
    return out;
  }

  test("no non-test file issues pg_advisory_xact_lock itself", () => {
    const offenders = [
      ...sources("app"),
      ...sources("lib"),
      ...sources("components"),
      ...sources("scripts"),
    ].filter(
      (file) => file !== OWNER && /pg_advisory_xact_lock/.test(codeOnly(read(file))),
    );
    assert.deepEqual(
      offenders,
      [],
      "take the lock through takeAdvisoryTransactionLock (lib/sequence-number.ts) instead",
    );
    assert.match(read(OWNER), /pg_advisory_xact_lock/, "and it still lives here");
  });

  test("lib/client-invoice.ts allocates invoice numbers under the lock", () => {
    // Same read-then-write race as the other allocators, on a money document:
    // two invoices created at the same moment read the same high-water number,
    // compute the same next one, and the loser collides on the unique index.
    const code = codeOnly(read("lib/client-invoice.ts"));
    assert.match(
      code,
      /takeAdvisoryTransactionLock\(\s*tx,/,
      "the client-invoice allocator must still take the lock, on its own tx",
    );
    // Per tenant AND per prefix, matching the number namespace it protects.
    assert.match(code, /client_invoice_number:\$\{tenantId\}:\$\{prefix\}/);
    assert.doesNotMatch(code, /pg_advisory_xact_lock/);
    // The lock is worth nothing unless the read happens after it.
    assert.ok(
      code.indexOf("takeAdvisoryTransactionLock(") <
        code.indexOf("tx.clientInvoice.findMany"),
      "the lock must be taken BEFORE the high-water read it protects",
    );
  });

  test("lib/client-invoice-payment.ts takes both payment locks, in order", () => {
    // Not numbering. The first lock makes the Idempotency-Key replay check
    // atomic; the second serializes writes to one invoice. Both are needed, and
    // the ORDER is load-bearing: two requests reusing one idempotency key
    // against different invoices would otherwise take the same two locks in
    // opposite orders and deadlock.
    const code = codeOnly(read("lib/client-invoice-payment.ts"));
    const keyLock = code.indexOf("client_invoice_payment_key:");
    const invoiceLock = code.indexOf("client_invoice_payment_invoice:");
    assert.ok(keyLock >= 0, "the idempotency-key lock must still be taken");
    assert.ok(invoiceLock >= 0, "the per-invoice lock must still be taken");
    assert.ok(
      keyLock < invoiceLock,
      "the idempotency key is locked FIRST; a stable order is what prevents " +
        "the same-key/different-invoice deadlock",
    );
    assert.equal(
      code.match(/takeAdvisoryTransactionLock\(/g)?.length,
      2,
      "both payment locks must go through the shared primitive",
    );
    assert.doesNotMatch(code, /pg_advisory_xact_lock/);
  });
});
