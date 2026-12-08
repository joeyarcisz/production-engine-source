import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("GLM's internal task-board response exists inside tenant scope", () => {
  const route = readFileSync(
    "app/api/production/tasks/internal/route.ts",
    "utf8",
  );

  assert.match(route, /requireAdminUser\(\)/);
  assert.match(route, /getInternalBoardId\(\)/);
  assert.match(route, /taskBoard\.findFirst/);
  assert.match(route, /orderBy: \[\{ status: "asc" \}, \{ position: "asc" \}\]/);
  assert.match(route, /checklist: \{ orderBy: \{ position: "asc" \} \}/);
  assert.match(route, /attachTaskAssignees\(board\.tasks\)/);
  assert.match(route, /withTenantRoute\(GETInner\)/);
});
