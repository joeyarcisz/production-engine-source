/**
 * lib/billing/enforcement.ts, the suspension gate mechanism (plan S5,
 * "billing without enforcement is theater"), built auth-independent: pure
 * status predicates now, wired into middleware/withAuth when auth lands.
 *
 * Semantics (launch plan §7.1 "nothing ever degrades mid-project"):
 *  - ACTIVE and PAST_DUE (dunning grace) are writable.
 *  - SUSPENDED and CANCELED block writes/AI-generation/sends…
 *  - …but EVERY status stays readable, read-only grace, whatever a tenant
 *    built keeps working.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  isWritable,
  isReadable,
  assertWritable,
  TenantNotWritableError,
} from "../../lib/billing/enforcement";

describe("status predicates", () => {
  test("ACTIVE and PAST_DUE are writable (dunning grace)", () => {
    assert.equal(isWritable("ACTIVE"), true);
    assert.equal(isWritable("PAST_DUE"), true);
  });

  test("SUSPENDED and CANCELED are not writable", () => {
    assert.equal(isWritable("SUSPENDED"), false);
    assert.equal(isWritable("CANCELED"), false);
  });

  test("every status is readable (read-only grace)", () => {
    for (const status of ["ACTIVE", "PAST_DUE", "SUSPENDED", "CANCELED"] as const) {
      assert.equal(isReadable(status), true, `${status} must stay readable`);
    }
  });
});

describe("assertWritable", () => {
  test("passes for writable tenants", () => {
    assert.doesNotThrow(() => assertWritable({ status: "ACTIVE" }));
    assert.doesNotThrow(() => assertWritable({ status: "PAST_DUE" }));
  });

  test("throws TenantNotWritableError for suspended tenants", () => {
    assert.throws(() => assertWritable({ status: "SUSPENDED" }), TenantNotWritableError);
  });

  test("the error carries HTTP 402 and the blocking status", () => {
    try {
      assertWritable({ status: "CANCELED" });
      assert.fail("should have thrown");
    } catch (err) {
      const e = err as TenantNotWritableError;
      assert.equal(e.httpStatus, 402);
      assert.equal(e.status, "CANCELED");
      assert.match(e.message, /read-only/i);
    }
  });
});
