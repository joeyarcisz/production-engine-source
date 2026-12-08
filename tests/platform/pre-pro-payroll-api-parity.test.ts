import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("GLM's payroll-packet contract is tenant-scoped and admin-only", () => {
  const route = read("app/api/pre-pro/payroll/[projectId]/route.ts");
  const permissions = read("lib/section-permissions.ts");

  assert.match(route, /requireAdminUser\(\{ adminOnly: true \}\)/);
  assert.match(route, /assertProjectTenant\(projectId, auth\.tenantId\)/);
  assert.match(route, /prisma\.payrollPacket\.findFirst\(\{ where: \{ projectId \} \}\)/);
  assert.match(route, /NextResponse\.json\(packet\)/);
  assert.match(route, /prisma\.payrollPacket\.upsert/);
  assert.match(route, /tenantId_projectId: \{ tenantId: auth\.tenantId, projectId \}/);
  assert.match(route, /formatZodError\(error\)/);
  assert.match(route, /description: "Updated payroll packet"/);
  assert.match(route, /action: "payroll_update"/);
  assert.match(route, /export const GET = withTenantRoute\(GETInner\)/);
  assert.match(route, /export const PUT = withTenantRoute\(PUTInner\)/);
  assert.match(permissions, /prefix: "\/api\/pre-pro\/payroll"/);
  assert.match(permissions, /methods: \["GET", "PUT"\]/);
});
