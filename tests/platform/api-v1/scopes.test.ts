/**
 * Scopes, generated from lib/api-v1/registry.ts: every non-public route
 * refuses a token without scopes and a token holding only an unrelated scope,
 * so a new route cannot ship without a scope check. Also the one partial
 * scope (crew calls on a shoot day need crew:read) and the public OpenAPI
 * document.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { ALL_READ_SCOPES, ALL_WRITE_SCOPES, bootApiV1, concretePath, seedWorkspace } from "./harness";

test("every registry route checks its scopes before it runs", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken, registry } = env;
  try {
    const a = await seedWorkspace(prisma, "scope-a");
    const empty = await makeToken(a.tenant.id, a.adminUserId, "No scopes", []);
    const full = await makeToken(a.tenant.id, a.adminUserId, "All reads", [...ALL_READ_SCOPES, "webhooks:manage"]);
    const writer = await makeToken(a.tenant.id, a.adminUserId, "All writes", [...ALL_READ_SCOPES, ...ALL_WRITE_SCOPES, "webhooks:manage"]);
    // A webhook endpoint answers only to the token that made it, so the reads use one `full` made.
    process.env.MCP_CREDENTIAL_KEY ??= Buffer.alloc(32, 7).toString("base64");
    const endpoint = await call("POST", "/api/v1/webhook-endpoints", {
      token: full.token,
      body: { name: "Scope check", url: "https://hooks.partner.example/pe", events: ["project_updated"] },
    });
    assert.equal(endpoint.status, 201, JSON.stringify(endpoint.body));
    const extra = { "/api/v1/webhook-endpoints/{id}": endpoint.body.id };

    const guarded = registry.V1_ROUTES.filter((route) => !route.public);
    assert.ok(guarded.length >= 17, "the registry lists every Phase A route");

    const otherTokens = new Map<string, Awaited<ReturnType<typeof makeToken>>>();
    for (const route of guarded) {
      const url = concretePath(route.path, a, extra);
      const denied = await call(route.method, url, { token: empty.token });
      assert.equal(denied.status, 403, `${route.method} ${route.path} lets a token with no scopes in`);
      assert.equal(denied.body.error.type, "permission");
      assert.equal(denied.body.error.code, "insufficient_scope");
      if (route.scopes.length > 0) {
        assert.equal(denied.body.error.param, route.scopes[0], `${route.path} names the missing scope`);

        // A token holding every OTHER scope is still refused.
        const others = [...ALL_READ_SCOPES, ...ALL_WRITE_SCOPES, "webhooks:manage"].filter((scope) => !route.scopes.includes(scope as never));
        // One token per scope set: a workspace holds at most 25 tokens.
        const setKey = others.join(",");
        const other = otherTokens.get(setKey) ?? (await makeToken(a.tenant.id, a.adminUserId, `Not ${route.scopes.join(" ")}`, others));
        otherTokens.set(setKey, other);
        const wrong = await call(route.method, url, { token: other.token });
        assert.equal(wrong.status, 403, `${route.method} ${route.path} answers without ${route.scopes.join(", ")}`);
        assert.equal(wrong.body.error.param, route.scopes[0]);
      }

      if (route.method === "GET") {
        const allowed = await call(route.method, url, { token: full.token });
        assert.equal(allowed.status, 200, `${route.method} ${route.path} refuses a token holding its scopes: ${JSON.stringify(allowed.body)}`);
      } else {
        // A write with its scope gets past the scope check; with no body it is then a 422 (or a 404/403 for a link it does not own).
        const allowed = await call(route.method, url, { token: writer.token });
        assert.notEqual(allowed.body?.error?.code, "insufficient_scope", `${route.method} ${route.path} refuses a token holding its scopes`);
      }
    }

    // Crew calls on a shoot day need crew:read; without it they are withheld, not an error.
    const scheduleOnly = await makeToken(a.tenant.id, a.adminUserId, "Schedule only", ["schedule:read"]);
    const day = await call("GET", `/api/v1/shoot-days/${a.shootDay.id}`, { token: scheduleOnly.token });
    assert.equal(day.status, 200);
    assert.equal(day.body.crew_calls, null);
    const withCrew = await call("GET", `/api/v1/shoot-days/${a.shootDay.id}`, { token: full.token });
    assert.deepEqual(withCrew.body.crew_calls, [{ name: "Dana Gaffer", role: "Gaffer", call_time: "06:30" }]);

    // The token form offers a scope once a route uses it: the Phase B writes and, with Phase C, webhooks:manage.
    assert.deepEqual(
      registry.offeredScopes().filter((scope) => scope.endsWith(":write") || scope === "webhooks:manage"),
      ["projects:write", "deliverables:write", "links:write", "webhooks:manage"],
    );

    // The OpenAPI document is public and lists every route in the registry.
    const doc = await call("GET", "/api/v1/openapi.json");
    assert.equal(doc.status, 200);
    assert.equal(doc.body.openapi, "3.1.0");
    for (const route of registry.V1_ROUTES) {
      const operation = doc.body.paths[route.path.replace(/^\/api\/v1/, "")]?.[route.method.toLowerCase()];
      assert.ok(operation, `${route.method} ${route.path} is missing from openapi.json`);
      assert.equal(operation.operationId, route.id);
    }
  } finally {
    await db.stop();
  }
});
