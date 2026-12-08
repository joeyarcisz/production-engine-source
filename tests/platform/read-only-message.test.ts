/**
 * The read-only error a locked workspace sees (lib/billing/enforcement.ts)
 * names its status in plain words, never the raw enum value.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { TenantNotWritableError, TENANT_STATUS_LABELS } from "../../lib/billing/enforcement";

test("a locked workspace is told its status in plain words and where to go", () => {
  for (const status of ["SUSPENDED", "CANCELED"] as const) {
    const error = new TenantNotWritableError(status);
    assert.equal(error.status, status);
    assert.doesNotMatch(error.message, new RegExp(`\\b${status}\\b`), `${status} reaches the screen raw`);
    assert.match(error.message, new RegExp(`This workspace is ${TENANT_STATUS_LABELS[status]} and read-only`));
    assert.match(error.message, /open Plan & Billing/);
  }
  assert.equal(new TenantNotWritableError("SUSPENDED").message.includes("paused"), true);
});
