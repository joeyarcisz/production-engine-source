import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("GLM's pending estimate response count exists inside tenant scope", () => {
  const route = readFileSync(
    "app/api/admin/estimates/pending-responses-count/route.ts",
    "utf8",
  );

  assert.match(route, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(route, /clientRespondedAt: \{ not: null \}/);
  assert.match(route, /responseAcknowledged: false/);
  assert.match(route, /status === "REVISION_REQUESTED"/);
  assert.match(route, /NextResponse\.json\(\{ count, hasRevisions \}\)/);
  assert.match(route, /withTenantRoute\(GETInner\)/);
});
