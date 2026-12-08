import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";
import {
  CHANGE_ORDER_NUMBER_PAD,
  CHANGE_ORDER_NUMBER_PREFIX,
  canTransitionChangeOrder,
  changeOrderBillingState,
  highestAllocatedChangeOrderNumber,
} from "../../lib/change-orders";

function read(relativePath: string) {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), "utf8");
}

/**
 * Both files document the lexical bug by QUOTING it, so an absence assertion
 * over the raw text fails on the explanation rather than on a regression.
 * Strip comments first and assert against code only, the way
 * tests/platform/purchase-orders-wiring.test.ts does.
 */
function codeOnly(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

test("change orders retain the donor approval state machine", () => {
  assert.equal(canTransitionChangeOrder("draft", "submitted"), true);
  assert.equal(canTransitionChangeOrder("submitted", "approved"), true);
  assert.equal(canTransitionChangeOrder("submitted", "rejected"), true);
  assert.equal(canTransitionChangeOrder("approved", "submitted"), false);
  assert.equal(canTransitionChangeOrder("rejected", "approved"), false);
});

test("change order billing is derived from linked invoice state", () => {
  assert.equal(
    changeOrderBillingState({
      invoicedClientInvoiceId: null,
      invoicedClientInvoice: null,
    }),
    "unbilled",
  );
  assert.equal(
    changeOrderBillingState({
      invoicedClientInvoiceId: "invoice-1",
      invoicedClientInvoice: { status: "sent" },
    }),
    "attached",
  );
  assert.equal(
    changeOrderBillingState({
      invoicedClientInvoiceId: "invoice-1",
      invoicedClientInvoice: { status: "paid" },
    }),
    "recovered",
  );
  assert.equal(
    changeOrderBillingState({
      invoicedClientInvoiceId: "invoice-1",
      invoicedClientInvoice: { status: "void" },
    }),
    "unbilled",
  );
});

test("change-order APIs and pages remain tenant scoped", () => {
  const route = readFileSync(
    new URL("../../app/api/change-orders/route.ts", import.meta.url),
    "utf8",
  );
  const detail = readFileSync(
    new URL(
      "../../app/app/production/projects/[id]/change-orders/[coId]/page.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(route, /withTenantRoute/);
  assert.match(route, /requireTenant/);
  assert.match(route, /deletedAt: null/);
  assert.match(detail, /runPageInTenantScope/);
  assert.match(detail, /projectId: id/);
});

test("cost exposure persists integer cents at the money boundary", () => {
  const schema = readFileSync(
    new URL("../../prisma/schema.prisma", import.meta.url),
    "utf8",
  );
  const wizard = readFileSync(
    new URL("../../components/admin/ChangeOrderWizard.tsx", import.meta.url),
    "utf8",
  );
  assert.match(schema, /lowCents\s+Int/);
  assert.match(schema, /highCents\s+Int/);
  assert.doesNotMatch(schema, /model CostExposure[\s\S]*?\n\s+low\s+Float/);
  assert.match(wizard, /Math\.round\(Number\(row\.low\) \* 100\)/);
});

/*
 * The change-order NUMBER allocator.
 *
 * These live here rather than in a new change-orders-wiring.test.ts because
 * this file already owns the change-order source assertions (see the
 * tenant-scoping and cents tests above), and splitting change-order file
 * reads across two suites is how one of them stops being updated. The
 * purchase-order equivalents are in purchase-orders-wiring.test.ts only
 * because that surface had no existing suite to join.
 */

test("lib/change-orders.ts numbers the way lib/po-number.ts does", () => {
  // Three allocators in one codebase disagreeing about whether numbering needs
  // a lock is how the fixed ones stop being copied. estimate-number.ts was
  // fixed under the 2026-05-18 P1-9 audit, po-number.ts after it; this pins the
  // third to the same shape.
  //
  // All three now take the lock through lib/sequence-number.ts instead of each
  // holding its own copy of the SQL, which is the same consolidation one step
  // further along. Assert against CODE, not raw text: all three files explain
  // the lock in prose, so a raw-text match goes on passing after the call is
  // deleted.
  assert.match(
    codeOnly(read("lib/estimate-number.ts")),
    /takeAdvisoryTransactionLock\(/,
  );
  assert.match(codeOnly(read("lib/po-number.ts")), /takeAdvisoryTransactionLock\(/);
  // The one place raw numbering SQL is allowed to live.
  assert.match(read("lib/sequence-number.ts"), /pg_advisory_xact_lock/);

  const code = codeOnly(read("lib/change-orders.ts"));
  assert.match(code, /export async function allocateChangeOrderNumberInTx/);
  // The lock is still taken, and still taken by this allocator.
  assert.match(
    code,
    /takeAdvisoryTransactionLock\(/,
    "the change-order allocator must still take the numbering lock",
  );
  assert.doesNotMatch(code, /pg_advisory_xact_lock/);
  // Per tenant AND per project, matching @@unique([tenantId, projectId, number]).
  // A tenant-only key would serialize every project against every other one for
  // no correctness gain. Only the lock CALL was shared; the key stays here,
  // with the index it protects.
  assert.match(code, /change_order_number:\$\{tenantId\}:\$\{projectId\}/);

  // The lexical sort is the bug, not the fix. See the unit tests below.
  assert.doesNotMatch(code, /orderBy:\s*\{\s*number:/);
  // The old export is gone, not merely unused: a leftover unlocked allocator is
  // one caller away from being back in the write path.
  assert.doesNotMatch(code, /export async function allocateChangeOrderNumber\(/);
});

test("POST /api/change-orders allocates the number INSIDE the transaction", () => {
  const route = codeOnly(read("app/api/change-orders/route.ts"));

  // This route used to be a bare prisma.changeOrder.create with no transaction
  // at all, so the transaction itself is part of what is being pinned.
  const transaction = route.indexOf("prisma.$transaction");
  const allocate = route.indexOf("allocateChangeOrderNumberInTx(");
  const create = route.indexOf("changeOrder.create");
  assert.ok(transaction >= 0, "allocation and insert must share one transaction");
  assert.ok(allocate >= 0, "the route must allocate through lib/change-orders.ts");
  assert.ok(create >= 0, "the route must still create the ChangeOrder");

  // THE REGRESSION GUARD. allocateChangeOrderNumberInTx takes a
  // pg_advisory_xact_lock, which Postgres releases the moment the transaction
  // ends. Hoisting the call above `prisma.$transaction(` reads as a harmless
  // tidy-up and silently removes the lock: the number would be computed with
  // nothing held, two producers submitting a change order on the same project
  // at the same moment would read the same latest number, collide on
  // @@unique([tenantId, projectId, number]), and the loser would get the
  // "Change order number collision, please retry" 409 for doing nothing wrong.
  assert.ok(
    allocate > transaction,
    "the number must be allocated INSIDE prisma.$transaction; the advisory lock " +
      "is transaction-scoped and is worth nothing to a caller that allocates first",
  );
  assert.ok(
    allocate < create,
    "the number has to exist before the row that carries it is inserted",
  );

  // The unique index stays as a backstop for rows this allocator did not mint.
  assert.match(route, /error\.code === "P2002"/);
  assert.match(route, /status: 409/);
});

/*
 * The pure half of the allocator. The lock needs two connections and is proved
 * against a real Postgres in
 * tests/platform/change-order-number-concurrency.integration.test.ts; what is
 * below is a function of the number set alone, so it needs no database, the
 * same split lib/estimate-number.ts and lib/po-number.ts use.
 */
describe("highestAllocatedChangeOrderNumber", () => {
  test("an empty project starts at 0, so the first change order is CO-001", () => {
    assert.equal(highestAllocatedChangeOrderNumber([]), 0);
  });

  test("counts up through an ordinary sequence", () => {
    assert.equal(highestAllocatedChangeOrderNumber(["CO-001", "CO-002"]), 2);
  });

  test("THE LEXICAL BUG: it counts past CO-999", () => {
    // This case is the reason the function exists, and three-digit padding puts
    // it within reach: it bites at the 1000th change order on a single project,
    // not at some unreachable ceiling. `orderBy: { number: "desc" }` is a STRING
    // sort on a String column, so "CO-999" sorts above "CO-1000" forever. Past
    // that point the old allocator would read 999 as the latest on every
    // subsequent create, mint CO-1000 again each time, and every insert after
    // the first would collide on @@unique([tenantId, projectId, number]):
    // change-order numbering stops working for that project permanently.
    const pastNineNineNine = ["CO-999", "CO-1000"];
    assert.equal(highestAllocatedChangeOrderNumber(pastNineNineNine), 1000);
    // And the sort the old allocator relied on really does disagree, so the
    // assertion above is measuring the bug rather than describing it.
    assert.equal([...pastNineNineNine].sort().reverse()[0], "CO-999");
  });

  test("a malformed row gets no vote, and never yields NaN", () => {
    const messy = ["CO-003", "CO-DRAFT", "CO-", "COX-1", null];
    const highest = highestAllocatedChangeOrderNumber(messy);
    assert.equal(highest, 3, "the real sequence still advances");
    assert.equal(Number.isNaN(highest), false);
    // Number("DRAFT") is NaN, NaN + 1 is NaN, and String(NaN).padStart(3, "0")
    // is the string "NaN". One hand-edited or imported row must not be able to
    // mint that and then keep minting it until the unique index throws.
    assert.match(
      String(highest + 1).padStart(CHANGE_ORDER_NUMBER_PAD, "0"),
      /^\d+$/,
    );
  });

  test("a number outside this prefix is ignored entirely", () => {
    // A PO or invoice number that ended up in the same column, or a tenant that
    // renumbered, must not drag the change-order sequence with it.
    assert.equal(
      highestAllocatedChangeOrderNumber(["PO-00042", "INV-9999", "CO-005"]),
      5,
    );
    assert.equal(highestAllocatedChangeOrderNumber(["PO-00042"]), 0);
  });

  test("padding round-trips: CO-007 reads back as 7", () => {
    assert.equal(highestAllocatedChangeOrderNumber(["CO-007"]), 7);
    assert.equal(
      `${CHANGE_ORDER_NUMBER_PREFIX}${String(7).padStart(CHANGE_ORDER_NUMBER_PAD, "0")}`,
      "CO-007",
    );
  });

  test("padding does not decide the value", () => {
    // Rows written either side of a padding change coexist. 42 is 42.
    assert.equal(highestAllocatedChangeOrderNumber(["CO-0042", "CO-041"]), 42);
  });
});
