import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("app/app/financials/procurement/page.tsx", "utf8");
const pager = readFileSync("components/admin/ListPager.tsx", "utf8");

test("Bills restores the donor paged commitment and payout queues", () => {
  for (const marker of [
    "DUE_ROWS = 16",
    "PAYOUT_ROWS = 10",
    "skip: (duePage - 1) * DUE_ROWS",
    'pageParam="duePage"',
    'pageParam="payPage"',
  ]) {
    assert.match(
      source,
      new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );
  }
  assert.match(source, /const payPages = pageCount\(ap\.rows\.length/);
  assert.match(source, /openPoCount > poRows\.length/);
  // This line used to forbid `noSpendHistory`, `dueSoonBounds` and
  // `withExampleTag`. All three are main's, all three are load-bearing, and
  // none of them conflicts with paging: a workspace that has never bought
  // anything reads a different sentence from one that is square with every
  // vendor, the due-soon read carries its own date window, and the row lists
  // keep the guided example tagged. Paging and the rule coexist, so the test
  // pins both.
  assert.match(source, /noSpendHistory/);
  assert.match(source, /dueSoonBounds\(\)/);
  assert.match(source, /withExampleTag/);
});

test("the shared GLM pager preserves sibling query parameters", () => {
  assert.match(pager, /pageParam: string = "page"/);
  assert.match(pager, /listPageHref\(basePath, params, page - 1, pageParam\)/);
  assert.match(pager, /Showing \{first\} to \{last\} of \{total\}/);
});
