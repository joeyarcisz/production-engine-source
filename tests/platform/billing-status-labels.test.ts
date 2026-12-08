import { test } from "node:test";
import assert from "node:assert/strict";
import { BILLING_STATUS_LABELS } from "../../components/admin/BillingSettings";

test("the billing card shows SUSPENDED as Paused", () => {
  assert.equal(BILLING_STATUS_LABELS.SUSPENDED, "Paused");
});

test("every billing status label is plain words, not a raw enum", () => {
  for (const [status, label] of Object.entries(BILLING_STATUS_LABELS)) {
    assert.ok(label.length > 0, `${status} has an empty label`);
    assert.notEqual(label, label.toUpperCase(), `${status} label is all-uppercase`);
    assert.ok(!label.includes("_"), `${status} label contains an underscore`);
  }
});
