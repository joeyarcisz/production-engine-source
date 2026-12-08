import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";

test("concurrent OAuth code and refresh reuse cannot create two live sessions", async () => {
  const url = process.env.TEST_CONCURRENCY_DATABASE_URL;
  assert.ok(url && !/connection_limit=1\b/.test(url), "OAuth replay protection requires TEST_CONCURRENCY_DATABASE_URL with real multi-connection Postgres");
  process.env.POSTGRES_PRISMA_URL = url;
  process.env.POSTGRES_URL_NON_POOLING = url;
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env: process.env, stdio: "pipe" });
  const { prismaUnsafe } = await import("../../lib/prisma");
  process.env.NEXT_PUBLIC_APP_URL = "https://production-engine.test";
  const oauth = await import("../../lib/oauth/server");
  const { CHATGPT_CLIENT_ID: clientId, CHATGPT_REDIRECT_URI: redirectUri } = await import("../../lib/mcp/chatgpt");
  const resource = oauth.mcpResourceUrl();
  const tenant = await prismaUnsafe.tenant.create({ data: { slug: `oauth-race-${randomUUID()}`, name: "OAuth race fixture", status: "ACTIVE" } });
  try {
    await prismaUnsafe.membership.create({ data: { tenantId: tenant.id, clerkUserId: "oauth-race-admin", email: "race@example.test", role: "ADMIN" } });
    const verifier = "v".repeat(43);
    const checked = await oauth.validateAuthorizeRequest(new URLSearchParams({ client_id: clientId, resource, scope: "read", redirect_uri: redirectUri, response_type: "code", state: "race-state", code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") }));
    assert.ok(checked.ok);
    const mintCode = async () => new URL(await oauth.approveAuthorization({ tenantId: tenant.id, userId: "oauth-race-admin", request: checked.request })).searchParams.get("code")!;
    const code = await mintCode();
    const input = (code: string) => ({ clientId, resource, code, redirectUri, codeVerifier: verifier });
    const raced = await Promise.allSettled([oauth.exchangeAuthorizationCode(input(code)), oauth.exchangeAuthorizationCode(input(code))]);
    assert.equal(raced.filter((result) => result.status === "fulfilled").length, 1);
    for (const result of raced) if (result.status === "fulfilled") assert.equal(await oauth.authenticateOAuthAccessToken(result.value.access_token), null, "code replay revokes the winning token too");

    const pair = await oauth.exchangeAuthorizationCode(input(await mintCode()));
    const refresh = { clientId, resource, refreshToken: pair.refresh_token };
    const refreshed = await Promise.allSettled([oauth.refreshAccessToken(refresh), oauth.refreshAccessToken(refresh)]);
    assert.equal(refreshed.filter((result) => result.status === "fulfilled").length, 1);
    for (const result of refreshed) if (result.status === "fulfilled") assert.equal(await oauth.authenticateOAuthAccessToken(result.value.access_token), null, "refresh replay revokes the winning token too");
  } finally {
    const { deleteTenant } = await import("../../scripts/delete-tenant");
    await deleteTenant(tenant.id);
    await prismaUnsafe.$disconnect();
  }
});
