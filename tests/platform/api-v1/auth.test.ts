/**
 * /api/v1 authentication: the kill switch, missing, unknown, revoked and
 * expired tokens, a demoted or suspended holder, an MCP OAuth token, the error
 * shape and request id, and proof that /api/mcp is unchanged apart from
 * refusing an expired token (FR-016).
 */
import test from "node:test";
import assert from "node:assert/strict";

import { ALL_READ_SCOPES, bootApiV1, seedWorkspace } from "./harness";

test("v1 answers only live admin tokens, and MCP only changes by refusing expired ones", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken, withTenant, tokens } = env;
  try {
    const a = await seedWorkspace(prisma, "auth-a");
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Partner", ALL_READ_SCOPES);

    // The happy path, and the shape of /me.
    const me = await call("GET", "/api/v1/me", { token });
    assert.equal(me.status, 200);
    assert.deepEqual(me.body.workspace, { id: a.tenant.id, name: "Studio auth-a", time_zone: "America/Chicago" });
    assert.deepEqual([...me.body.token.scopes].sort(), [...ALL_READ_SCOPES].sort());
    assert.equal(me.body.token.expires_at, null);
    assert.match(me.headers.get("x-request-id") ?? "", /^req_[A-Za-z0-9]+$/);
    assert.equal(me.headers.get("cache-control"), "no-store");

    // Missing and malformed credentials.
    const none = await call("GET", "/api/v1/me");
    assert.equal(none.status, 401);
    assert.equal(none.body.error.type, "authentication");
    assert.equal(none.body.error.code, "missing_token");
    assert.match(none.body.request_id, /^req_/);
    assert.equal(none.body.request_id, none.headers.get("x-request-id"), "the body and header carry the same request id");
    assert.deepEqual(Object.keys(none.body).sort(), ["error", "request_id"]);

    const unknown = await call("GET", "/api/v1/me", { token: "pe_not-a-real-token-at-all-xxxxxxxxxx" });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.error.code, "invalid_token");

    // An MCP OAuth access token is not a v1 credential.
    const oauth = await call("GET", "/api/v1/me", { token: "peo_example-access-token-xxxxxxxxxxxxxxxx" });
    assert.equal(oauth.status, 401);
    assert.equal(oauth.body.error.code, "invalid_token");

    // A demoted or suspended holder loses access at once.
    await prisma.membership.updateMany({ where: { clerkUserId: a.adminUserId }, data: { role: "MEMBER" } });
    assert.equal((await call("GET", "/api/v1/me", { token })).status, 401);
    await prisma.membership.updateMany({ where: { clerkUserId: a.adminUserId }, data: { role: "ADMIN", status: "SUSPENDED" } });
    assert.equal((await call("GET", "/api/v1/me", { token })).status, 401);
    await prisma.membership.updateMany({ where: { clerkUserId: a.adminUserId }, data: { status: "ACTIVE" } });
    assert.equal((await call("GET", "/api/v1/me", { token })).status, 200);

    // Expired and future expiries.
    const expired = await makeToken(a.tenant.id, a.adminUserId, "Old", ALL_READ_SCOPES, new Date(Date.now() - 60_000));
    const expiredCall = await call("GET", "/api/v1/me", { token: expired.token });
    assert.equal(expiredCall.status, 401);
    assert.equal(expiredCall.body.error.code, "invalid_token");
    const future = new Date(Date.now() + 86_400_000);
    const later = await makeToken(a.tenant.id, a.adminUserId, "Later", ["projects:read"], future);
    const laterMe = await call("GET", "/api/v1/me", { token: later.token });
    assert.equal(laterMe.status, 200);
    assert.equal(laterMe.body.token.expires_at, future.toISOString());

    // Revoked.
    const revokedToken = await makeToken(a.tenant.id, a.adminUserId, "Revoked", ALL_READ_SCOPES);
    await withTenant({ tenantId: a.tenant.id }, () => tokens.revokeApiToken(revokedToken.id, a.adminUserId));
    assert.equal((await call("GET", "/api/v1/me", { token: revokedToken.token })).status, 401);

    // The list the admin sees carries scopes and expiry.
    const listed = await withTenant({ tenantId: a.tenant.id }, () => tokens.listApiTokens());
    const partner = listed.find((row) => row.name === "Partner")!;
    assert.deepEqual([...partner.scopes].sort(), [...ALL_READ_SCOPES].sort());
    assert.equal(partner.expiresAt, null);
    assert.equal(listed.find((row) => row.name === "Later")!.expiresAt, future.toISOString());

    // The kill switch: with the flag off every v1 route is a 404, token or not.
    process.env.API_V1_ENABLED = "0";
    const off = await call("GET", "/api/v1/me", { token });
    assert.equal(off.status, 404);
    assert.equal(off.body.error.type, "not_found");
    assert.equal((await call("GET", "/api/v1/openapi.json")).status, 404);
    delete process.env.API_V1_ENABLED;
    assert.equal((await call("GET", "/api/v1/me", { token })).status, 404, "unset means off");
    process.env.API_V1_ENABLED = "1";

    // MCP is unchanged: a scoped token still works there, a legacy token with
    // no scopes still works, a canceled plan is still 401, and the one
    // difference is that an expired token is refused.
    const { POST } = await import("../../../app/api/mcp/route");
    const mcp = async (bearer: string) =>
      (
        await POST(
          new Request("http://localhost/api/mcp", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer}` },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
          }),
        )
      ).status;
    const legacy = await makeToken(a.tenant.id, a.adminUserId, "Legacy", []);
    assert.equal(await mcp(token), 200);
    assert.equal(await mcp(legacy.token), 200);
    assert.equal(await mcp(expired.token), 401);
    assert.equal(await mcp(later.token), 200);
    await prisma.tenant.update({ where: { id: a.tenant.id }, data: { status: "CANCELED" } });
    assert.equal(await mcp(token), 401, "MCP still answers 401 for a lapsed plan");
    await prisma.tenant.update({ where: { id: a.tenant.id }, data: { status: "ACTIVE" } });

    // Existing tokens migrate with no scopes and no expiry (FR-021).
    const legacyRow = await prisma.apiToken.findUniqueOrThrow({ where: { id: legacy.id } });
    assert.deepEqual(legacyRow.scopes, []);
    assert.equal(legacyRow.expiresAt, null);
  } finally {
    await db.stop();
  }
});
