/**
 * Static wiring checks for the purchase-orders write path, matching the
 * convention in tests/platform/change-orders.test.ts and
 * module6-crew-invoice-route.test.ts: cheap, no DB required, catches
 * structural regressions (wrong call order, a dropped guard, a UI control
 * left disconnected) that the DB-backed suite in
 * purchase-orders.integration.test.ts does not, because that suite calls
 * the domain functions directly rather than the route text itself.
 *
 * Pre-fix, this file's imports and matches all fail: lib/po-number.ts,
 * app/api/purchase-orders/route.ts, and app/api/purchase-orders/[id]/cancel/
 * route.ts did not exist, and neither IssuePurchaseOrderButton nor
 * CancelPurchaseOrderButton had a caller.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test, { describe } from "node:test";
import {
  canTransitionPurchaseOrder,
  type PurchaseOrderStatus,
} from "../../lib/vendor-commitment-status";
import {
  PURCHASE_ORDER_NUMBER_PAD,
  PURCHASE_ORDER_NUMBER_PREFIX,
  highestAllocatedPurchaseOrderNumber,
} from "../../lib/po-number";

function read(relativePath: string) {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), "utf8");
}

/**
 * Every allocator documents the lock and the lexical bug by QUOTING them, so an
 * assertion over the raw text passes on the explanation rather than on the
 * code. Strip comments first, the same helper
 * tests/platform/change-orders.test.ts uses.
 */
function codeOnly(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

test("purchase-order status transitions match the donor state machine", () => {
  assert.equal(canTransitionPurchaseOrder("issued", "partially_invoiced"), true);
  assert.equal(canTransitionPurchaseOrder("issued", "fully_invoiced"), true);
  assert.equal(canTransitionPurchaseOrder("issued", "cancelled"), true);
  assert.equal(canTransitionPurchaseOrder("partially_invoiced", "cancelled"), true);
  assert.equal(canTransitionPurchaseOrder("fully_invoiced", "cancelled"), false);
  assert.equal(canTransitionPurchaseOrder("cancelled", "cancelled"), true);
  assert.equal(canTransitionPurchaseOrder("cancelled", "issued" as PurchaseOrderStatus), false);
  assert.equal(canTransitionPurchaseOrder("unknown-status", "cancelled"), false);
});

test("POST /api/purchase-orders is tenant-scoped, H5-preflighted, and atomic", () => {
  const route = read("app/api/purchase-orders/route.ts");
  assert.match(route, /export const POST = withTenantRoute\(POST_inner\)/);
  assert.match(route, /requireAdminUser\(\{ adminOnly: true \}\)/);

  // H5: the client-supplied commitmentId must be resolved through a
  // tenant-scoped findFirst before it ever reaches a write.
  const preflight = route.indexOf("vendorCommitment.findFirst");
  const transaction = route.indexOf("prisma.$transaction");
  const create = route.indexOf("purchaseOrder.create");
  const void_ = route.indexOf('voidCommitmentLedgerEntry(\n        "vendor_commitment"');
  const write = route.indexOf("writeCommitmentLedgerEntry(");
  assert.ok(preflight >= 0, "commitmentId must be resolved via a tenant-scoped findFirst");
  assert.ok(transaction >= 0, "PO creation and ledger effects must share a transaction");
  assert.ok(preflight < transaction, "the H5 preflight must happen before the transaction opens");
  assert.ok(create > transaction && create < void_, "the PO row must be created first");
  assert.ok(
    void_ > create && void_ < write,
    "the commitment's own ledger row must be voided before the PO's row is written, " +
      "or a reader between those two writes would see both rows live and double-count",
  );
  assert.ok(write > void_, "the PO's committed ledger row must be written last");
  assert.match(route, /error\.code === "P2002"/);
  assert.match(route, /status: 409/);
  assert.match(route, /allocatePurchaseOrderNumberInTx\(/);

  // THE REGRESSION GUARD. allocatePurchaseOrderNumberInTx takes a
  // pg_advisory_xact_lock, which Postgres releases the moment the transaction
  // ends. Allocating before `prisma.$transaction(` opens, which is exactly
  // what this route used to do, means the lock is already gone by the time
  // the insert runs, and two producers issuing a PO on the same project at the
  // same moment both read the same latest number, collide on
  // @@unique([tenantId, projectId, number]), and one of them gets a 409 telling
  // them to press the button again. Moving the call back out reads as a
  // harmless tidy-up and silently restores that race, so it is pinned here.
  const allocate = route.indexOf("allocatePurchaseOrderNumberInTx(");
  assert.ok(allocate >= 0, "the route must allocate through lib/po-number.ts");
  assert.ok(
    allocate > transaction,
    "the number must be allocated INSIDE prisma.$transaction; the advisory lock " +
      "is transaction-scoped and is worth nothing to a caller that allocates first",
  );
  assert.ok(
    allocate < create,
    "the number has to exist before the row that carries it is inserted",
  );
});

test("cancel route is tenant-scoped, transition-guarded, and voids the ledger atomically", () => {
  const route = read("app/api/purchase-orders/[id]/cancel/route.ts");
  assert.match(route, /export const POST = withTenantRoute\(POST_inner\)/);
  assert.match(route, /requireAdminUser\(\{ adminOnly: true \}\)/);
  assert.match(route, /purchaseOrder\.findFirst\(\{ where: \{ id \} \}\)/);
  assert.match(route, /canTransitionPurchaseOrder\(po\.status, "cancelled"\)/);
  assert.match(route, /status: 409/);

  const transaction = route.indexOf("prisma.$transaction");
  const update = route.indexOf("purchaseOrder.update");
  const void_ = route.indexOf("voidCommitmentLedgerEntry(");
  assert.ok(transaction >= 0 && update > transaction && void_ > update);
});

/*
 * The three checks below pin the INVERSE edges of the supersession model to
 * the routes. Their money behavior is proved on a real database in
 * tests/platform/purchase-order-supersession.integration.test.ts, which
 * transcribes these transactions; these assertions are what stop the routes
 * and that suite from drifting apart while both stay green.
 */

test("cancelling a PO hands the committed figure back inside the same transaction", () => {
  const route = read("app/api/purchase-orders/[id]/cancel/route.ts");
  assert.match(route, /syncCommitmentSupersession/);

  const transaction = route.indexOf("prisma.$transaction");
  const update = route.indexOf("purchaseOrder.update");
  const sync = route.indexOf("await syncCommitmentSupersession(");
  assert.ok(sync > update && update > transaction, "the sync must run inside the transaction, after the status flip");
  assert.match(route, /syncCommitmentSupersession\(\s*po\.commitmentId,/);
  // The status flip has to be committed to this tx BEFORE the sync looks for a
  // live PO, or the sync sees the PO it is retiring and restores nothing.
  assert.ok(
    route.indexOf('data: { status: "cancelled" }') < sync,
    "the PO must already read as cancelled when the live-PO lookup runs",
  );
  assert.ok(sync < route.indexOf("return result"), "the sync must be awaited before the tx returns");
});

test("editing a commitment cannot resurrect a superseded ledger row", () => {
  const route = read("app/api/vendor-commitments/[id]/route.ts");
  const helper = read("lib/vendor-commitment-detail.ts");
  // A bare reconcile ends in writeCommitmentLedgerEntry, whose upsert sets
  // voidedAt: null. That is exactly how a PO-superseded row came back to life
  // and double-counted the vendor. The thin donor-compatible route delegates
  // to the helper, and that helper must synchronize inside its transaction.
  assert.match(route, /updateVendorCommitment\(id,/);
  assert.doesNotMatch(helper, /reconcileCommitmentLedgerEntry/);
  assert.match(helper, /await syncCommitmentSupersession\(/);
  assert.ok(
    helper.indexOf("await syncCommitmentSupersession(") >
      helper.indexOf("tx.vendorCommitment.update"),
    "the sync must run after the edit inside the helper transaction",
  );
});

test("cancelling a commitment with a live PO is refused before any write", () => {
  const route = read("app/api/vendor-commitments/[id]/cancel/route.ts");
  assert.match(route, /livePurchaseOrderForCommitment\(id\)/);
  assert.match(route, /Cancel purchase order \$\{livePurchaseOrder\.number\} first/);
  assert.match(route, /status: 409/);
  assert.ok(
    route.indexOf("livePurchaseOrderForCommitment(id)") < route.indexOf("prisma.$transaction"),
    "the guard must run before the transaction opens, not inside it",
  );
  // No silent cascade: the commitment cancel must never void a PO's row.
  assert.doesNotMatch(route, /voidCommitmentLedgerEntry\(\s*"purchase_order"/);
});

test("lib/po-number.ts numbers the way lib/estimate-number.ts does", () => {
  // This file used to assert the OPPOSITE: that po-number.ts allocated
  // optimistically with `orderBy: { number: "desc" }` and no lock, "the same
  // shape as allocateChangeOrderNumber". That shape is the read-then-write race
  // the audit found, and it was already fixed for estimate numbers. Two
  // allocators in one codebase disagreeing about whether numbering needs a lock
  // is how the fixed one stops being copied.
  //
  // The lock itself now lives in lib/sequence-number.ts and both allocators
  // call it, rather than each carrying its own copy of the SQL. Assert against
  // CODE, not raw text: every one of these files explains the lock in prose, so
  // a raw-text match goes on passing after the call is deleted.
  const estimateCode = codeOnly(read("lib/estimate-number.ts"));
  assert.match(estimateCode, /takeAdvisoryTransactionLock\(/);

  const poCode = codeOnly(read("lib/po-number.ts"));
  assert.match(poCode, /export async function allocatePurchaseOrderNumberInTx/);
  // The lock is still taken, and still taken by this allocator.
  assert.match(
    poCode,
    /takeAdvisoryTransactionLock\(/,
    "the PO allocator must still take the numbering lock",
  );
  // Per tenant AND per project, matching @@unique([tenantId, projectId, number]).
  // A tenant-only key would serialize every project against every other one for
  // no correctness gain. Only the lock CALL was shared; the key stays here,
  // with the index it protects.
  assert.match(poCode, /purchase_order_number:\$\{tenantId\}:\$\{projectId\}/);
  // lib/sequence-number.ts is where the statement itself lives now, and the one
  // place raw numbering SQL is allowed. A fourth inline copy is the regression.
  assert.match(read("lib/sequence-number.ts"), /pg_advisory_xact_lock/);
  assert.doesNotMatch(poCode, /pg_advisory_xact_lock/);

  // The lexical sort is the bug, not the fix. See the unit tests below.
  assert.doesNotMatch(poCode, /orderBy:\s*\{\s*number:/);
  // The old export is gone, not merely unused: a leftover unlocked allocator is
  // a caller away from being back in the write path.
  assert.doesNotMatch(poCode, /export async function allocatePurchaseOrderNumber\(/);
});

/*
 * The pure half of the allocator. The lock needs two connections and is proved
 * against a real Postgres in
 * tests/platform/purchase-order-number-concurrency.integration.test.ts; what is
 * below is a function of the number set alone, so it needs no database, the
 * same split lib/estimate-number.ts and its two test files use.
 */
describe("highestAllocatedPurchaseOrderNumber", () => {
  test("an empty project starts at 0, so the first PO is PO-00001", () => {
    assert.equal(highestAllocatedPurchaseOrderNumber([]), 0);
  });

  test("counts up through an ordinary sequence", () => {
    assert.equal(
      highestAllocatedPurchaseOrderNumber(["PO-00001", "PO-00002"]),
      2,
    );
  });

  test("THE LEXICAL BUG: it counts past PO-99999", () => {
    // This case is the reason the function exists. `orderBy: { number: "desc" }`
    // is a STRING sort on a String column, so "PO-99999" sorts above
    // "PO-100000" forever. A project that passes 99999 POs would read 99999 as
    // the latest on every subsequent create, mint PO-100000 again each time,
    // and every insert after the first would collide on
    // @@unique([tenantId, projectId, number]): numbering stops working for
    // that project permanently.
    const pastNinetyNineThousand = ["PO-99999", "PO-100000"];
    assert.equal(
      highestAllocatedPurchaseOrderNumber(pastNinetyNineThousand),
      100000,
    );
    // And the sort the old allocator relied on really does disagree, so the
    // assertion above is measuring the bug rather than describing it.
    assert.equal([...pastNinetyNineThousand].sort().reverse()[0], "PO-99999");
  });

  test("a malformed row gets no vote, and never yields NaN", () => {
    const messy = ["PO-00003", "PO-DRAFT", "PO-", "POX-1", null];
    const highest = highestAllocatedPurchaseOrderNumber(messy);
    assert.equal(highest, 3, "the real sequence still advances");
    assert.equal(Number.isNaN(highest), false);
    // Number("DRAFT") is NaN, NaN + 1 is NaN, and String(NaN).padStart(5, "0")
    // is the string "00NaN". One hand-edited or imported row must not be able
    // to mint that and then keep minting it until the unique index throws.
    assert.match(
      String(highest + 1).padStart(PURCHASE_ORDER_NUMBER_PAD, "0"),
      /^\d+$/,
    );
  });

  test("a number outside this prefix is ignored entirely", () => {
    // A change-order or invoice number that ended up in the same column, or a
    // tenant that renumbered, must not drag the PO sequence with it.
    assert.equal(
      highestAllocatedPurchaseOrderNumber(["CO-00042", "INV-9999", "PO-00005"]),
      5,
    );
    assert.equal(highestAllocatedPurchaseOrderNumber(["CO-00042"]), 0);
  });

  test("padding round-trips: PO-00007 reads back as 7", () => {
    assert.equal(highestAllocatedPurchaseOrderNumber(["PO-00007"]), 7);
    assert.equal(
      `${PURCHASE_ORDER_NUMBER_PREFIX}${String(7).padStart(PURCHASE_ORDER_NUMBER_PAD, "0")}`,
      "PO-00007",
    );
  });

  test("padding does not decide the value", () => {
    // Rows written either side of a padding change coexist. 42 is 42.
    assert.equal(
      highestAllocatedPurchaseOrderNumber(["PO-000042", "PO-00041"]),
      42,
    );
  });
});

test("both write actions have a reachable UI caller, not just an API route", () => {
  const commitmentsPage = read("app/app/vendors/commitments/page.tsx");
  const purchaseOrdersPage = read("app/app/vendors/purchase-orders/page.tsx");
  const issueButton = read("components/admin/IssuePurchaseOrderButton.tsx");
  const cancelButton = read("components/admin/CancelPurchaseOrderButton.tsx");

  assert.match(commitmentsPage, /IssuePurchaseOrderButton/);
  assert.match(issueButton, /fetch\("\/api\/purchase-orders"/);
  assert.match(issueButton, /MONEY_INPUT_PROPS/);

  assert.match(purchaseOrdersPage, /CancelPurchaseOrderButton/);
  assert.match(cancelButton, /fetch\(\s*`\/api\/purchase-orders\/\$\{purchaseOrderId\}\/cancel`/);
});

test("the commitment and purchase-order workflows add no loading boundary", () => {
  // tests/platform/authenticated-status-honesty.test.ts enforces the global
  // rule; this is a narrow, fast confirmation scoped to the vendors surface
  // this change touched.
  const dir = new URL("../../app/app/vendors/", import.meta.url);
  const entries = readdirSync(dir, { recursive: true }) as string[];
  const loadingFiles = entries.filter((entry) =>
    /^(commitments|purchase-orders)\/.*loading\.tsx$/.test(entry.toString()),
  );
  assert.deepEqual(loadingFiles, []);
});
