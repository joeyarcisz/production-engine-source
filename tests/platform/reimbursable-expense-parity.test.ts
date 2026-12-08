import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("reimbursable expenses restore the donor persistence contract", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const migration = readFileSync(
    "prisma/migrations/20260810000000_reimbursable_expense_parity/migration.sql",
    "utf8",
  );
  const registry = readFileSync("lib/model-registry.ts", "utf8");

  assert.match(schema, /model ReimbursableExpense \{/);
  assert.match(schema, /amountCents\s+Int/);
  assert.match(schema, /markupPercent\s+Float\?/);
  assert.match(schema, /invoicedClientInvoice\s+ClientInvoice\?/);
  assert.match(schema, /project\s+Project @relation\([^\n]+onDelete: Restrict/);
  assert.match(migration, /CREATE TABLE "ReimbursableExpense"/);
  assert.match(migration, /ON DELETE RESTRICT/);
  assert.match(registry, /"ReimbursableExpense"/);
});

test("reimbursable project API is tenant-scoped and cents-native", () => {
  const route = readFileSync(
    "app/api/production/projects/[id]/reimbursables/route.ts",
    "utf8",
  );
  assert.match(route, /amountCents: z\.number\(\)\.int\(\)\.positive\(\)/);
  assert.match(route, /prisma\.reimbursableExpense\.findMany/);
  assert.match(route, /prisma\.reimbursableExpense\.create/);
  assert.match(route, /createdByUserId: context\.userId \|\| null/);
  assert.match(route, /export const GET = withTenantRoute\(GET_inner\)/);
  assert.match(route, /export const POST = withTenantRoute\(POST_inner\)/);
});

test("project financials derive reimbursable billing exposure from invoice state", () => {
  const financials = readFileSync("lib/project-financials.ts", "utf8");
  assert.match(financials, /prisma\.reimbursableExpense\.findMany/);
  assert.match(financials, /invoicedClientInvoice: \{ is: \{ status: "void" \} \}/);
  assert.match(
    financials,
    /Math\.round\(row\.amountCents \* \(1 \+ \(row\.markupPercent \?\? 0\) \/ 100\)\)/,
  );
  assert.match(
    financials,
    /unbilledReimbursableCount: unbilledReimbursables\.length/,
  );
  assert.doesNotMatch(financials, /const reimbursableTotalCents = 0/);
});
