import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const routePath = new URL(
  "../../app/api/crew-invoices/[id]/route.ts",
  import.meta.url,
);

test("crew invoice mutation is tenant scoped and no longer a deferred stub", async () => {
  const source = await readFile(routePath, "utf8");
  assert.match(source, /requireAdminUser\(\{ adminOnly: true \}\)/);
  assert.match(source, /crewInvoice\.findFirst\(\{[\s\S]*?where: \{ id \}/);
  assert.match(source, /export const PATCH = withTenantRoute\(PATCHInner\)/);
  assert.doesNotMatch(source, /status:\s*501|workflow becomes available|CLONE-NOTE/);
});

test("mark-paid is an atomic cents ledger transition", async () => {
  const source = await readFile(routePath, "utf8");
  // The guarded transition lives in lib/crew-invoice-mark-paid.ts so the bank
  // payment suggestion (lib/plaid-finance-db.ts) shares it.
  const helper = await readFile(new URL("../../lib/crew-invoice-mark-paid.ts", import.meta.url), "utf8");
  const transaction = source.indexOf("prisma.$transaction");
  const call = source.indexOf("transitionCrewInvoiceToPaid(tx,");
  assert.ok(transaction >= 0, "status and ledger mutation must share a transaction");
  assert.ok(call > transaction, "the paid transition must run inside the route's transaction");
  const guardedTransition = helper.indexOf("status: { not: \"PAID\" }");
  const ledger = helper.lastIndexOf("reconcileCommitmentLedgerEntry(");
  assert.ok(guardedTransition >= 0, "paid transition must use an atomic status guard");
  assert.ok(ledger > guardedTransition, "paid transition must reconcile the commitment ledger after the guard");
  assert.match(source, /crewInvoiceAmountCents/);
  assert.match(source, /amountCents,/);
  assert.doesNotMatch(source, /amount:\s*amountCents\s*\/\s*100/);
});

test("reversing paid voids the ledger and clears paidAt", async () => {
  const source = await readFile(routePath, "utf8");
  assert.match(source, /reversingPaid \? \{ paidAt: null \}/);
  assert.match(source, /voidCommitmentLedgerEntry\(/);
});
