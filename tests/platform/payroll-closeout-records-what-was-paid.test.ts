import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// A payroll closeout is opened at wrap, before the payroll company has cut
// the checks. The route accepted vendor, total paid and notes on PATCH, but
// the only caller sent the state, so once opened a closeout read
// "Total paid --" for good and the wrap packet carried no payroll cost.
const read = (path: string) => readFileSync(resolve(path), "utf8");

const ACTIONS = "components/admin/wrap/PayrollCloseoutActions.tsx";
const PAGE = "app/app/production/projects/[id]/wrap/closeouts/page.tsx";
const ROUTE = "app/api/wrap/payroll-closeouts/[id]/route.ts";

test("the closeout card can save vendor, total paid and notes after opening", () => {
  const actions = read(ACTIONS);
  const save = actions.slice(
    actions.indexOf("function saveDetails"),
    actions.indexOf("return (", actions.indexOf("function saveDetails")),
  );
  assert.match(save, /payrollVendorName: vendorName\.trim\(\) === "" \? null : vendorName\.trim\(\)/);
  assert.match(save, /totalPaidCents: paidCents/);
  assert.match(save, /notes: noteDraft\.trim\(\) === "" \? null : noteDraft\.trim\(\)/);
  // Dollars typed by the producer become integer cents once, on save.
  assert.match(save, /paidCents = parseMoneyToCents\(paid\)/);
  assert.match(actions, /Edit details/);
  assert.match(actions, /Save details/);
});

test("the page hands the card the values it edits, in the route's shape", () => {
  const page = read(PAGE);
  const usage = page.slice(page.indexOf("<PayrollCloseoutActions"), page.indexOf("/>", page.indexOf("<PayrollCloseoutActions")));
  assert.match(usage, /payrollVendorName=\{payrollCloseout\.payrollVendorName\}/);
  assert.match(usage, /totalPaidCents=\{payrollCloseout\.totalPaidCents\}/);
  assert.match(usage, /notes=\{payrollCloseout\.notes\}/);

  const route = read(ROUTE);
  assert.match(route, /payrollVendorName: z\.string\(\)\.nullable\(\)\.optional\(\)/);
  assert.match(route, /totalPaidCents: z\.number\(\)\.nullable\(\)\.optional\(\)/);
  assert.match(route, /if \(body\.totalPaidCents !== undefined\)\s*data\.totalPaidCents = body\.totalPaidCents/);
});
