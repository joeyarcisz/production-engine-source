import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("donor finance runtime routes are present and tenant scoped", () => {
  const routes = [
    "app/api/change-orders/[id]/route.ts",
    "app/api/finance/[projectId]/efc/route.ts",
    "app/api/finance/[projectId]/hot-cost-snapshots/route.ts",
    "app/api/finance/actualization/[id]/route.ts",
    "app/api/finance/overage-requests/[id]/route.ts",
    "app/api/production/projects/[id]/financials/route.ts",
    "app/api/production/projects/[id]/scenarios/route.ts",
    "app/api/production/projects/[id]/scenarios/[scenarioId]/route.ts",
  ].map(read);

  for (const source of routes) {
    assert.match(source, /withTenantRoute/);
    assert.doesNotMatch(source, /prismaUnsafe/);
  }
  assert.match(routes[0]!, /export const GET/);
  assert.match(routes[0]!, /export const PATCH/);
  assert.match(routes[3]!, /export const DELETE/);
  assert.match(routes[4]!, /Cannot delete a resolved overage request/);
  assert.match(routes[6]!, /export const POST/);
  assert.match(routes[7]!, /export const DELETE/);
});

test("finance runtime converts cents only at cloned UI boundaries", () => {
  const efc = read("lib/efc.ts");
  const actualization = read("app/api/finance/actualization/[id]/route.ts");
  const snapshots = read(
    "app/api/finance/[projectId]/hot-cost-snapshots/route.ts",
  );

  assert.match(efc, /lineGrandTotalCents\(line\) \/ 100/);
  assert.match(efc, /amountCents \/ 100/);
  assert.match(actualization, /Math\.round\(body\.actualAmount \* 100\)/);
  assert.match(actualization, /actualAmount: entry\.actualCents \/ 100/);
  assert.match(snapshots, /Math\.round\(efc\.forecast \* 100\)/);
  assert.match(snapshots, /forecastTotal: snapshot\.forecastTotalCents \/ 100/);
});

test("budget scenario kinds preserve the donor UI contract", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read(
    "prisma/migrations/20260809000000_budget_scenario_kind_parity/migration.sql",
  );
  for (const kind of ["upside", "downside", "client_ask"]) {
    assert.match(schema, new RegExp(`\\n  ${kind}\\n`));
    assert.match(migration, new RegExp(`'${kind}'`));
  }
});
