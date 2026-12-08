/**
 * Live 2026-09-23: "Share for Review" minted /estimate-review/<token> links
 * that 404ed, because the page was never built. The team copy now exists,
 * shows the producer's full fee math, and cannot accept the estimate.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { CatalogCategory } from "@prisma/client";

import { buildDisplayRows } from "../../components/admin/EstimateClientView";

const PAGE = "app/estimate-review/[token]/page.tsx";

const fee = [
  { name: "Production fee", category: "PRODUCTION_FEE" as CatalogCategory, rateType: "PERCENT_OF_SUBTOTAL", unitRate: 20, quantity: 1, days: 1, lineTotal: 6000 },
  { name: "Contingency", category: "PRODUCTION_FEE" as CatalogCategory, rateType: "PERCENT_OF_SUBTOTAL", unitRate: 5, quantity: 1, days: 1, lineTotal: 1500 },
];

test("the page the share link points at exists", () => {
  assert.ok(existsSync(PAGE));
  const route = readFileSync("app/api/estimates/[id]/share/route.ts", "utf8");
  assert.match(route, /pathPrefix: "estimate-review"/);
});

test("only a share token opens it, and it offers no Approve", () => {
  const src = readFileSync(PAGE, "utf8");
  assert.match(src, /resolved\.matched !== "shareToken"/);
  assert.match(src, /shareToken: token/);
  assert.match(src, /isShareExpired\(estimate\.shareExpiresAt\)/);
  assert.doesNotMatch(src, /EstimatePortalClient/);
  assert.match(src, /mode="DETAILED" internal/);
});

test("the team copy keeps every fee row; the client copy still folds them", () => {
  const internal = buildDisplayRows("PRODUCTION_FEE" as CatalogCategory, fee, true);
  assert.deepEqual(internal.map((r) => r.name), ["Production fee", "Contingency"]);
  assert.ok(internal.every((r) => r.rateExpression.length > 0));
  const client = buildDisplayRows("PRODUCTION_FEE" as CatalogCategory, fee);
  assert.deepEqual(client.map((r) => [r.name, r.lineTotal]), [["Production fee", 7500]]);
});

test("the estimate button says who the link is for", () => {
  const src = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
  assert.match(src, /Share with Team\n/);
});
