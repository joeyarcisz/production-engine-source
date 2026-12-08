import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the links page queries the estimate team-review share token", () => {
  const page = readFileSync("app/app/project-engine/links/page.tsx", "utf8");
  assert.match(page, /shareToken: \{ not: null \}/);
  assert.match(page, /buildShareUrl\("estimate-review"/);
  assert.match(page, /`\/api\/estimates\/\$\{e\.id\}\/share`/);
});

test("the table renders a team section and counts only unexpired links", () => {
  const table = readFileSync("app/app/project-engine/links/LiveLinksTable.tsx", "utf8");
  assert.match(table, /<Section kind="team"/);
  assert.match(table, /\.filter\(\(row\) => !row\.expired\)\.length/);
});

test("the team kind warns about costs and markup", () => {
  const table = readFileSync("app/app/project-engine/links/LiveLinksTable.tsx", "utf8");
  const teamBlockMatch = table.match(/team: \{[\s\S]*?\},/);
  assert.ok(teamBlockMatch, "expected a team entry in KIND_META");
  assert.match(teamBlockMatch![0], /costs and markup/);
});

test("the estimate share route still exposes DELETE at the estimate-review path prefix", () => {
  const route = readFileSync("app/api/estimates/[id]/share/route.ts", "utf8");
  assert.match(route, /pathPrefix: "estimate-review"/);
  assert.match(route, /export const DELETE = handlers\.DELETE/);
});
