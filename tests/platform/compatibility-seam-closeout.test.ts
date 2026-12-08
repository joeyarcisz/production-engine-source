import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(path), "utf8");

test("hot-cost API restores the donor approver identity shape", () => {
  const route = read("app/api/shoot/hot-costs/[id]/route.ts");
  assert.match(route, /withApprovedByUser/);
  assert.match(route, /prisma\.authUser\.findUnique/);
  assert.match(route, /approvedByUser/);
});

test("completed compatibility paths no longer carry clone deferrals", () => {
  for (const path of [
    "app/api/production/schedule/[id]/equipment/route.ts",
    "app/api/shoot/hot-costs/[id]/route.ts",
    "app/app/production/projects/[id]/shoot/hot-costs/page.tsx",
    "app/app/projects/page.tsx",
    "app/app/projects/[id]/page.tsx",
    "lib/crew-invoice-amount.ts",
  ]) {
    assert.doesNotMatch(read(path), /CLONE-NOTE/, path);
  }
});
