import { test } from "node:test";
import assert from "node:assert/strict";
import { quickBooksApiBase } from "../../lib/quickbooks";

test("QuickBooks API host follows QUICKBOOKS_ENVIRONMENT", () => {
  assert.equal(quickBooksApiBase(undefined), "https://quickbooks.api.intuit.com/v3/company");
  assert.equal(quickBooksApiBase("production"), "https://quickbooks.api.intuit.com/v3/company");
  assert.equal(quickBooksApiBase(" Sandbox "), "https://sandbox-quickbooks.api.intuit.com/v3/company");
});
