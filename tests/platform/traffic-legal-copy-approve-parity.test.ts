import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("GLM's dedicated legal-copy approval transition exists in tenant scope", () => {
  const route = readFileSync(
    "app/api/traffic/legal-copy/[id]/approve/route.ts",
    "utf8",
  );

  assert.match(route, /requireAdminUser\(\{ adminOnly: true \}\)/);
  assert.match(route, /legalCopyVariant\.findFirst/);
  assert.match(route, /approvedAt !== null/);
  assert.match(route, /"Already approved"/);
  assert.match(route, /approvedByUserId: auth\.id/);
  assert.match(route, /approvedAt: new Date\(\)/);
  assert.match(route, /action: "approve_legal_copy"/);
  assert.match(route, /withTenantRoute\(POSTInner\)/);
});
