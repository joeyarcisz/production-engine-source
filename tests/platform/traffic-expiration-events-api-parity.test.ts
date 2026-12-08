import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyTenantScope } from "@/lib/tenant-scope";

test("GLM's expiration-event queue exists inside tenant scope", () => {
  const route = readFileSync(
    "app/api/traffic/expiration-events/route.ts",
    "utf8",
  );

  assert.match(route, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(
    route,
    /rightsWindowId\s*=\s*url\.searchParams\.get\("rightsWindowId"\)/,
  );
  assert.match(route, /projectId = url\.searchParams\.get\("projectId"\)/);
  assert.match(route, /acknowledgedParam = url\.searchParams\.get\("acknowledged"\)/);
  assert.match(route, /firedParam = url\.searchParams\.get\("fired"\)/);
  assert.match(route, /since = url\.searchParams\.get\("since"\)/);
  assert.match(route, /project: \{ deletedAt: null \}/);
  assert.match(route, /orderBy: \[\{ firedAt: "desc" \}, \{ daysBefore: "asc" \}\]/);
  assert.match(route, /take: 200/);
  assert.match(route, /withTenantRoute\(GETInner\)/);
});

test("expiration-event list reads cannot cross workspace boundaries", () => {
  const scoped = applyTenantScope(
    {
      model: "ExpirationEvent",
      operation: "findMany",
      args: { where: { firedAt: { not: null } } },
    },
    { tenantId: "tenant-a" },
  );

  assert.deepEqual(scoped.where, {
    AND: [{ firedAt: { not: null } }, { tenantId: "tenant-a" }],
  });
  assert.throws(() =>
    applyTenantScope(
      { model: "ExpirationEvent", operation: "findMany", args: {} },
      undefined,
    ),
  );
});
