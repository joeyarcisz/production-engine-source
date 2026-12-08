import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(
  new URL("../../app/app/portal/requests/page.tsx", import.meta.url),
  "utf8",
);
const requestsRoute = readFileSync(
  new URL("../../app/api/admin/portal/requests/route.ts", import.meta.url),
  "utf8",
);
const taskRoute = readFileSync(
  new URL(
    "../../app/api/admin/portal/[projectId]/tasks/[taskId]/route.ts",
    import.meta.url,
  ),
  "utf8",
);

test("portal request queue preserves the donor operator surface", () => {
  assert.match(page, /Client Requests/);
  assert.match(page, /No open client requests across any project/);
  assert.match(page, /Urgent/);
  assert.match(page, /Mark Done/);
  assert.match(page, /formatAdminDate/);
});

test("portal request reads and writes run inside tenant scope", () => {
  assert.match(requestsRoute, /withTenantRoute/);
  assert.match(requestsRoute, /assignedTo: "producer"/);
  assert.match(taskRoute, /withTenantRoute/);
  assert.match(taskRoute, /where: \{ id: taskId, projectId \}/);
  assert.match(taskRoute, /requireTenant\(\)\.tenantId/);
});

test("mark done creates the client-facing completion notification", () => {
  assert.match(taskRoute, /body\.status === "done"/);
  assert.match(taskRoute, /task\.createdBy === "client"/);
  assert.match(taskRoute, /type: "task_completed"/);
  assert.match(taskRoute, /forAdmin: false/);
});
