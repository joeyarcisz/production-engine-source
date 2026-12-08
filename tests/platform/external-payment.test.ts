import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  EXTERNAL_PAYMENT_METHODS,
  externalPaymentLabel,
  externalPaymentLedgerRows,
  externalPaymentMetadata,
  externalPaymentMethodLabel,
  toExternalPaymentMethod,
} from "@/lib/external-payment";

/**
 * Cash collected outside Production Engine's own invoicing.
 *
 * The defect: a project billed from the workspace's accounting package, or
 * paid by a check that never touched an invoice here, had no row anywhere, so
 * its money page read "$0 collected, full contract still needs billing"
 * forever on a job that was fully paid.
 *
 * The invariant that makes the fix correct is the PAIR. One collection writes
 * both an `invoiced` row and a `paid` row under one sourceId. Writing only
 * `paid` would leave remaining-to-bill at the full contract value and drive
 * remaining-to-collect negative, because lib/project-financials.ts computes
 * that figure as non-invoice invoiced minus non-invoice received.
 */

const BASE = {
  projectId: "proj_1",
  amountCents: 800_000,
  method: "quickbooks" as const,
  reference: "QB-1042",
};

const PAID_AT = new Date("2026-08-01T15:00:00Z");

test("one collection becomes exactly two rows, invoiced and paid", () => {
  const rows = externalPaymentLedgerRows(BASE, "ext_abc", PAID_AT);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((row) => row.lifecycleStage),
    ["invoiced", "paid"],
  );
});

test("both rows share one sourceId, so voiding removes the pair", () => {
  const rows = externalPaymentLedgerRows(BASE, "ext_abc", PAID_AT);
  assert.equal(rows[0].sourceId, "ext_abc");
  assert.equal(rows[1].sourceId, "ext_abc");
});

test("both rows carry the full amount", () => {
  // Not split between the stages. Each stage is its own cohort in
  // getProjectFinancials: invoiced says it was billed, paid says it landed.
  const rows = externalPaymentLedgerRows(BASE, "ext_abc", PAID_AT);
  assert.equal(rows[0].amountCents, 800_000);
  assert.equal(rows[1].amountCents, 800_000);
});

test("only the paid row is stamped paidAt", () => {
  const [invoiced, paid] = externalPaymentLedgerRows(BASE, "ext_abc", PAID_AT);
  assert.equal(invoiced.paidAt, undefined);
  assert.equal(paid.paidAt?.toISOString(), PAID_AT.toISOString());
});

test("rows use the external_payment source type, not manual", () => {
  // `manual` is already taken by the document-invoice ledger rows written by
  // lib/client-invoice-ledger-status.ts. Sharing it would make listing and
  // voiding an external payment depend on reading metadata to tell them apart.
  for (const row of externalPaymentLedgerRows(BASE, "ext_abc", PAID_AT)) {
    assert.equal(row.sourceType, "external_payment");
    assert.equal(row.category, "client_billing");
  }
});

test("the label names the method and the reference", () => {
  assert.equal(
    externalPaymentLabel("check", "  1042  "),
    "Collected outside Production Engine via Check: 1042",
  );
  assert.equal(
    externalPaymentLabel("ach", null),
    "Collected outside Production Engine via ACH",
  );
  assert.equal(
    externalPaymentLabel("cash", "   "),
    "Collected outside Production Engine via Cash",
  );
});

test("a blank reference is stored as null, not an empty string", () => {
  assert.equal(externalPaymentMetadata("card", "   ").reference, null);
  assert.equal(externalPaymentMetadata("card", undefined).reference, null);
  assert.equal(externalPaymentMetadata("card", " 99 ").reference, "99");
  assert.equal(externalPaymentMetadata("card", "99").kind, "external_payment");
});

test("an unrecognised stored method reads back as other", () => {
  // Metadata is a Json column: an older row, or a hand-edited one, can hold
  // anything. The list must still render rather than crash on a bad label.
  assert.equal(toExternalPaymentMethod("wire"), "other");
  assert.equal(toExternalPaymentMethod(undefined), "other");
  assert.equal(toExternalPaymentMethod(7), "other");
  assert.equal(toExternalPaymentMethod("ach"), "ach");
});

test("every method has a display label", () => {
  for (const method of EXTERNAL_PAYMENT_METHODS) {
    assert.ok(externalPaymentMethodLabel(method).length > 0);
  }
});

test("project financials exclude only client invoices from the ledger", () => {
  // getProjectFinancials reads non-client-invoice ledger rows into the
  // expected/invoiced/received buckets. If that filter ever became an
  // allowlist of source types, external payments would stop counting and this
  // whole feature would go silently back to reading $0 collected.
  const source = readFileSync("lib/project-financials.ts", "utf8");
  assert.match(source, /sourceType:\s*\{\s*not:\s*"client_invoice"\s*\}/);
});

test("the ledger enum carries the external_payment value", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const block = schema.match(/enum RevenueSourceType \{([\s\S]*?)\}/);
  assert.ok(block);
  assert.match(block[1], /^\s*external_payment\s*$/m);
});

test("recording a payment is not blocked on the project being closed", () => {
  // Deliberate. The money has already landed in the bank, and a finished job
  // whose money page reads $0 collected is the state this endpoint exists to
  // correct. Gating it on an open project would make that uncorrectable
  // without reopening the project.
  const route = readFileSync(
    "app/api/production/projects/[id]/external-payments/route.ts",
    "utf8",
  );
  assert.doesNotMatch(route, /refuseIfProjectClosed|isWrapReadOnly/);
});
