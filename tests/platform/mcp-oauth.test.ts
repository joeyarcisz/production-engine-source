import test from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { startDatabase } from "./helpers/ephemeral-db";
import { CHATGPT_TOOL_NAMES } from "../../lib/mcp/chatgpt";
import { resolveSection } from "../../lib/section-permissions";

(globalThis as unknown as { AsyncLocalStorage: typeof AsyncLocalStorage }).AsyncLocalStorage = AsyncLocalStorage;

const clientId = "production-engine-chatgpt";
const redirectUri = "https://chatgpt.com/connector_platform_oauth_redirect";
const resource = "https://production-engine.test/api/mcp";
const verifier = "a".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const authorization = () => new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, resource, scope: "read", response_type: "code", code_challenge_method: "S256", code_challenge: challenge, state: "chatgpt-state" });

test("OpenAI OAuth isolates ChatGPT and loopback resources while preserving generic access and replay guards", async () => {
  const db = await startDatabase();
  assert.ok(db, "OAuth security proof requires a runnable database; never skip");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.NEXT_PUBLIC_APP_URL = "https://production-engine.test";
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const oauth = await import("../../lib/oauth/server");
    const { createApiToken } = await import("../../lib/api-tokens");
    const { POST } = await import("../../app/api/mcp/route");
    const { POST: tokenPost } = await import("../../app/api/oauth/token/route");
    process.env.SESSION_SECRET = "chatgpt-test-session-secret-0123456789abcdef";
    await prismaUnsafe.authUser.create({ data: { id: "oauth-admin", email: "admin@a.test", passwordHash: "unused-in-cookie-test" } });
    const a = await prismaUnsafe.tenant.create({ data: { slug: "chatgpt-a", status: "ACTIVE", name: "OAuth Studio A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "chatgpt-b", status: "ACTIVE", name: "OAuth Studio B" } });
    await prismaUnsafe.membership.createMany({ data: [
      { tenantId: a.id, clerkUserId: "oauth-admin", email: "admin@a.test", role: "ADMIN" },
      { tenantId: b.id, clerkUserId: "oauth-other", email: "admin@b.test", role: "OWNER" },
      { tenantId: a.id, clerkUserId: "oauth-member", email: "member@a.test", role: "MEMBER" },
    ] });
    const clientA = await prismaUnsafe.client.create({ data: { tenantId: a.id, name: "Client A" } });
    const clientB = await prismaUnsafe.client.create({ data: { tenantId: b.id, name: "Client B" } });
    const own = await prismaUnsafe.project.create({ data: { tenantId: a.id, clientId: clientA.id, name: "Accessible project" } });
    const other = await prismaUnsafe.project.create({ data: { tenantId: b.id, clientId: clientB.id, name: "Private project" } });

    assert.equal(resolveSection("/api/mcp").kind, "ungated");
    assert.equal(resolveSection("/api/mcp/future-route").kind, "unclassified");
    assert.equal(oauth.isAllowedRedirectUri(redirectUri), true);
    for (const callback of [redirectUri + "?x=1", redirectUri + "/", "https://chatgpt.com/other", "https://chatgpt.com.evil.test/connector_platform_oauth_redirect"]) {
      assert.equal(oauth.isAllowedRedirectUri(callback), false, callback);
    }
    assert.equal(oauth.authorizationServerMetadata().authorization_response_iss_parameter_supported, true);
    assert.deepEqual(oauth.protectedResourceMetadata().scopes_supported, ["read", "estimate"]);
    for (const [key, value] of Object.entries({ client_id: "attacker", redirect_uri: "https://evil.test/callback", resource: "https://evil.test/api/mcp", scope: "write", response_type: "token", code_challenge_method: "plain", code_challenge: "a".repeat(44), state: "" })) {
      const query = authorization(); query.set(key, value);
      assert.equal((await oauth.validateAuthorizeRequest(query)).ok, false, key);
    }
    for (const key of ["resource", "scope", "state"]) {
      const query = authorization(); query.delete(key);
      assert.equal((await oauth.validateAuthorizeRequest(query)).ok, false, `missing ${key}`);
    }
    const duplicate = authorization(); duplicate.append("redirect_uri", redirectUri);
    assert.equal((await oauth.validateAuthorizeRequest(duplicate)).ok, false);
    const checked = await oauth.validateAuthorizeRequest(authorization());
    assert.ok(checked.ok);
    const now = new Date();
    const mintCode = async (userId = "oauth-admin", date = now) => new URL(await oauth.approveAuthorization({ tenantId: a.id, userId, request: checked.request, now: date })).searchParams.get("code")!;
    const codeInput = (code: string) => ({ code, clientId, redirectUri, codeVerifier: verifier, resource });
    const refreshInput = (refreshToken: string) => ({ refreshToken, clientId, resource });
    const link = async () => oauth.exchangeAuthorizationCode(codeInput(await mintCode()), now);
    const rpc = async (bearer: string, method: string, params: unknown = {}) => {
      const response = await POST(new Request("http://localhost/api/mcp", { method: "POST", headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
      return { status: response.status, body: await response.json(), headers: response.headers };
    };

    await assert.rejects(mintCode("oauth-member"), /owner or admin/);
    const code = await mintCode();
    const stored = await prismaUnsafe.oAuthGrant.findUniqueOrThrow({ where: { codeHash: oauth.sha256Hex(code) } });
    assert.notEqual(stored.codeHash, code);
    for (const invalid of [{ codeVerifier: "b".repeat(43) }, { redirectUri: "https://evil.test" }, { resource: "https://evil.test" }, { resource: null }, { clientId: "evil" }]) {
      await assert.rejects(oauth.exchangeAuthorizationCode({ ...codeInput(code), ...invalid }, now), oauth.OAuthError);
    }
    const pair = await oauth.exchangeAuthorizationCode(codeInput(code), now);
    assert.equal(pair.scope, "read");
    const principal = await oauth.authenticateOAuthAccessToken(pair.access_token, now);
    assert.equal(principal?.tenantId, a.id);
    assert.equal(principal?.access, "chatgpt:read");
    assert.equal(await oauth.authenticateOAuthAccessToken(pair.access_token, new Date(now.getTime() + 3_600_000)), null);

    const listed = await rpc(pair.access_token, "tools/list");
    assert.equal(listed.status, 200);
    assert.equal(listed.headers.get("cache-control"), "no-store");
    assert.deepEqual(new Set(listed.body.result.tools.map((entry: { name: string }) => entry.name)), CHATGPT_TOOL_NAMES);
    for (const tool of listed.body.result.tools) {
      assert.deepEqual(tool.securitySchemes, [{ type: "oauth2", scopes: ["read"] }]);
      assert.deepEqual(tool.annotations, { title: tool.title, readOnlyHint: true, destructiveHint: false, openWorldHint: false });
    }
    const found = await rpc(pair.access_token, "tools/call", { name: "list_projects", arguments: { tenantId: b.id } });
    assert.deepEqual(found.body.result.structuredContent.data.map((row: { id: string }) => row.id), [own.id]);
    assert.equal((await rpc(pair.access_token, "tools/call", { name: "get_project", arguments: { projectId: other.id } })).body.result.isError, true);
    assert.equal((await rpc(pair.access_token, "tools/call", { name: "get_cash_position" })).body.error.code, -32602);

    await assert.rejects(oauth.refreshAccessToken({ ...refreshInput(pair.refresh_token), resource: "https://evil.test" }, now));
    const second = await oauth.refreshAccessToken(refreshInput(pair.refresh_token), now);
    const third = await oauth.refreshAccessToken(refreshInput(second.refresh_token), now);
    assert.equal(await oauth.authenticateOAuthAccessToken(pair.access_token, now), null);
    await assert.rejects(oauth.refreshAccessToken({ ...refreshInput(pair.refresh_token), clientId: "evil" }, now));
    assert.ok(await oauth.authenticateOAuthAccessToken(third.access_token, now), "wrong client cannot revoke a grant");
    await assert.rejects(oauth.refreshAccessToken(refreshInput(pair.refresh_token), now), /already used/);
    assert.equal(await oauth.authenticateOAuthAccessToken(third.access_token, now), null, "any consumed refresh token revokes the family, even after two rotations");
    // Exercise the actual migration backfill against a pre-upgrade grant shape.
    const upgraded = await link();
    const upgradedGrant = (await oauth.authenticateOAuthAccessToken(upgraded.access_token, now))!;
    const oldRefresh = "peor_before_upgrade";
    await prismaUnsafe.oAuthGrant.update({ where: { id: upgradedGrant.tokenId }, data: { previousRefreshTokenHash: oauth.sha256Hex(oldRefresh) } });
    const migration = readFileSync("prisma/migrations/20261029000000_oauth_refresh_history/migration.sql", "utf8");
    await prismaUnsafe.$executeRawUnsafe(migration.slice(migration.indexOf('INSERT INTO "OAuthConsumedRefreshToken"')));
    const upgradedNext = await oauth.refreshAccessToken(refreshInput(upgraded.refresh_token), now);
    await assert.rejects(oauth.refreshAccessToken(refreshInput(oldRefresh), now), /already used/);
    assert.equal(await oauth.authenticateOAuthAccessToken(upgradedNext.access_token, now), null);
    const rolling = await link();
    const rollingId = (await oauth.authenticateOAuthAccessToken(rolling.access_token, now))!.tokenId;
    await prismaUnsafe.oAuthGrant.update({ where: { id: rollingId }, data: { previousRefreshTokenHash: oauth.sha256Hex("peor_rolling_upgrade") } });
    const rollingNext = await oauth.refreshAccessToken(refreshInput(rolling.refresh_token), now);
    await assert.rejects(oauth.refreshAccessToken(refreshInput("peor_rolling_upgrade"), now), /already used/);
    assert.equal(await oauth.authenticateOAuthAccessToken(rollingNext.access_token, now), null, "retain previous hashes written by the old deployment after migration");
    const replayCode = await mintCode();
    const replayed = await oauth.exchangeAuthorizationCode(codeInput(replayCode), now);
    await assert.rejects(oauth.exchangeAuthorizationCode(codeInput(replayCode), now), /already used/);
    assert.equal(await oauth.authenticateOAuthAccessToken(replayed.access_token, now), null);

    const expired = await mintCode("oauth-admin", new Date(now.getTime() - 600_000));
    await assert.rejects(oauth.exchangeAuthorizationCode(codeInput(expired), now), /expired/);
    const expiring = await link();
    await assert.rejects(oauth.refreshAccessToken(refreshInput(expiring.refresh_token), new Date(now.getTime() + 90 * 86_400_000)), /expired/);
    const revoked = await link();
    const revokeId = (await oauth.authenticateOAuthAccessToken(revoked.access_token, now))!.tokenId;
    assert.equal(await withTenant({ tenantId: b.id }, () => oauth.revokeOAuthConnection(revokeId, "oauth-other")), false);
    assert.equal(await withTenant({ tenantId: a.id }, () => oauth.revokeOAuthConnection(revokeId, "oauth-admin")), true);
    assert.equal(await oauth.authenticateOAuthAccessToken(revoked.access_token, now), null);
    await assert.rejects(oauth.refreshAccessToken(refreshInput(revoked.refresh_token), now));
    const demoted = await link();
    await prismaUnsafe.membership.updateMany({ where: { tenantId: a.id, clerkUserId: "oauth-admin" }, data: { role: "MEMBER" } });
    assert.equal(await oauth.authenticateOAuthAccessToken(demoted.access_token, now), null);
    await assert.rejects(oauth.refreshAccessToken(refreshInput(demoted.refresh_token), now));
    await prismaUnsafe.membership.updateMany({ where: { tenantId: a.id, clerkUserId: "oauth-admin" }, data: { role: "ADMIN" } });

    // Dynamic registration is restricted by its validated callback, never its display name.
    const registered = await oauth.registerClient({ client_name: "Any name", redirect_uris: [redirectUri] });
    const dynamicQuery = authorization(); dynamicQuery.set("client_id", registered.client_id);
    const dynamic = await oauth.validateAuthorizeRequest(dynamicQuery); assert.ok(dynamic.ok);
    const dynamicCode = new URL(await oauth.approveAuthorization({ tenantId: a.id, userId: "oauth-admin", request: dynamic.request })).searchParams.get("code")!;
    const dynamicPair = await oauth.exchangeAuthorizationCode({ ...codeInput(dynamicCode), clientId: registered.client_id });
    assert.equal((await oauth.authenticateOAuthAccessToken(dynamicPair.access_token))?.access, "chatgpt:read");
    const legacy = await withTenant({ tenantId: a.id }, () => createApiToken({ name: "Existing client", userId: "oauth-admin" }));
    assert.equal((await rpc(legacy.token, "tools/list")).body.result.tools.length, 24);

    // The portable package uses its own audience, independent of callback or client name.
    const openaiResource = `${resource}/openai`;
    const { POST: openaiPost } = await import("../../app/api/mcp/openai/route");
    const { GET: openaiMetadata } = await import("../../app/api/oauth/protected-resource/openai/route");
    assert.equal(resolveSection("/api/mcp/openai").kind, "ungated");
    for (const sibling of ["/api/mcp/openai/future-route", "/api/mcp/openai-other"]) {
      assert.equal(resolveSection(sibling).kind, "unclassified");
    }
    const metadata = await openaiMetadata().json();
    assert.equal(metadata.resource, openaiResource);
    assert.deepEqual(metadata.scopes_supported, ["read"]);
    const nextConfig = (await import("../../next.config")).default;
    const rewrites = await nextConfig.rewrites!();
    assert.ok(Array.isArray(rewrites));
    const rewriteIndex = rewrites.findIndex((row) => row.source === "/.well-known/oauth-protected-resource/api/mcp/openai");
    assert.ok(rewriteIndex >= 0 && rewriteIndex < rewrites.findIndex((row) => row.source.includes(":path*")));
    assert.equal(rewrites[rewriteIndex].destination, "/api/oauth/protected-resource/openai");
    const openaiRpc = async (bearer: string, method = "tools/list", params: unknown = {}) => {
      const response = await openaiPost(new Request(openaiResource, { method: "POST", headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
      return { status: response.status, body: await response.json(), headers: response.headers };
    };
    const anonymous = await openaiRpc("");
    assert.equal(anonymous.status, 401);
    assert.ok(anonymous.headers.get("www-authenticate")?.includes(oauth.protectedResourceMetadataUrl(true)));
    assert.equal((await openaiRpc(legacy.token)).status, 401, "workspace API keys cannot bypass the dedicated audience");
    assert.equal((await openaiRpc(dynamicPair.access_token)).status, 401, "legacy ChatGPT tokens keep their original audience");
    assert.equal((await openaiPost(new Request(resource, { method: "POST", headers: { Authorization: `Bearer ${legacy.token}` } }))).status, 401, "the OpenAI wrapper rejects API keys even with a misleading generic URL");

    // Render the actual consent page with a signed-in fixture and real request validation.
    // Only presentation dependencies and the session lookup are stubbed, as in sign-in-signed-in.test.ts.
    const pageExports: { default?: (props: { searchParams: Promise<Record<string, string>> }) => Promise<ReactElement> } = {};
    const runtimeRequire = createRequire(import.meta.url);
    const pageCode = ts.transpileModule(readFileSync("app/oauth/authorize/page.tsx", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
    new Function("require", "exports", pageCode)((id: string) => {
      if (id.endsWith(".module.css")) return { default: {} };
      if (id === "@/components/marketing/SiteChrome") return { AuthPage: ({ children }: { children: ReactNode }) => createElement("main", {}, children) };
      if (id === "./ConsentButtons") return { ConsentButtons: () => null };
      if (id === "@/lib/app-auth") return { getPageTenant: async () => ({ ctx: { tenantId: a.id, tenantName: a.name, userId: "oauth-admin", role: "ADMIN", status: "ACTIVE" }, email: "admin@a.test" }) };
      return runtimeRequire(id);
    }, pageExports);
    const renderConsent = async (query: URLSearchParams) => renderToStaticMarkup(await pageExports.default!({ searchParams: Promise.resolve(Object.fromEntries(query)) })).replaceAll("<!-- -->", "");

    for (const callback of [redirectUri, "http://127.0.0.1:53682/callback"]) {
      const client = await oauth.registerClient({ client_name: "Untrusted display name", redirect_uris: [callback] });
      const query = authorization();
      query.set("client_id", client.client_id); query.set("redirect_uri", callback);
      query.set("resource", openaiResource); query.set("scope", "read estimate");
      const approved = await oauth.validateAuthorizeRequest(query); assert.ok(approved.ok);
      assert.equal(approved.request.resource, openaiResource);
      assert.equal(approved.request.scope, "read");
      for (const key of ["state", "scope"]) {
        const missing = new URLSearchParams(query); missing.delete(key);
        assert.equal((await oauth.validateAuthorizeRequest(missing)).ok, false);
      }
      const consent = await renderConsent(query);
      assert.match(consent, /19 read-only production tools/);
      assert.match(consent, /excludes bank feeds and third-party integrations/);
      assert.match(consent, /It can&#x27;t change anything\./);
      assert.doesNotMatch(consent, /connected bank feed|Start AI estimates/);
      const code = new URL(await oauth.approveAuthorization({ tenantId: a.id, userId: "oauth-admin", request: approved.request, now })).searchParams.get("code")!;
      const input = { code, clientId: client.client_id, redirectUri: callback, codeVerifier: verifier, resource: openaiResource };
      for (const wrongResource of [resource, `${openaiResource}/`, "https://evil.test/api/mcp/openai", null]) {
        await assert.rejects(oauth.exchangeAuthorizationCode({ ...input, resource: wrongResource }, now), /another resource/);
      }
      const tokens = await oauth.exchangeAuthorizationCode(input, now);
      assert.equal(tokens.scope, "read");
      assert.equal(await oauth.authenticateOAuthAccessToken(tokens.access_token, now), null);
      assert.equal((await rpc(tokens.access_token, "tools/list")).status, 401, "restricted token cannot reach the generic catalog");
      assert.equal((await POST(new Request(openaiResource, { method: "POST", headers: { Authorization: `Bearer ${tokens.access_token}` } }))).status, 401, "the generic wrapper cannot be switched to the OpenAI audience through its URL");
      const principal = await oauth.authenticateOAuthAccessToken(tokens.access_token, now, openaiResource); assert.ok(principal);
      assert.equal(principal.access, "chatgpt:read");
      const tools = (await openaiRpc(tokens.access_token)).body.result.tools;
      assert.deepEqual(new Set(tools.map((tool: { name: string }) => tool.name)), CHATGPT_TOOL_NAMES);
      for (const tool of tools) {
        assert.equal(tool.annotations.readOnlyHint, true);
        assert.deepEqual(tool.securitySchemes, [{ type: "oauth2", scopes: ["read"] }]);
      }
      for (const name of ["start_estimate", "get_estimate", "get_cash_position", "list_bank_transactions", "list_uncoded_bank_spend", "list_saturation_projects", "list_saturation_transactions"]) {
        assert.equal((await openaiRpc(tokens.access_token, "tools/call", { name })).body.error.code, -32602, name);
      }
      assert.equal((await openaiRpc(tokens.access_token, "tools/call", { name: "get_project", arguments: { projectId: other.id } })).body.result.isError, true);
      const refresh = { refreshToken: tokens.refresh_token, clientId: client.client_id, resource: openaiResource };
      for (const wrongResource of [resource, null]) {
        await assert.rejects(oauth.refreshAccessToken({ ...refresh, resource: wrongResource }, now), /another resource/);
      }
      const rotated = await oauth.refreshAccessToken(refresh, now);
      assert.equal(rotated.scope, "read");
      await assert.rejects(oauth.refreshAccessToken({ ...refresh, resource }, now), /another resource/);
      assert.equal((await openaiRpc(rotated.access_token)).status, 200);
      assert.equal(await oauth.authenticateOAuthAccessToken(rotated.access_token, new Date(now.getTime() + 3_600_000), openaiResource), null);
      await prismaUnsafe.membership.updateMany({ where: { tenantId: a.id, clerkUserId: "oauth-admin" }, data: { role: "MEMBER" } });
      assert.equal((await openaiRpc(rotated.access_token)).status, 401);
      await prismaUnsafe.membership.updateMany({ where: { tenantId: a.id, clerkUserId: "oauth-admin" }, data: { role: "ADMIN" } });
      await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status: "SUSPENDED" } });
      assert.equal((await openaiRpc(rotated.access_token)).status, 401);
      await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status: "ACTIVE" } });
      await assert.rejects(oauth.refreshAccessToken(refresh, now), /already used/);
      assert.equal((await openaiRpc(rotated.access_token)).status, 401, "refresh replay still revokes the resource-bound grant");
      // The same loopback client retains generic opt-in estimate access at the original resource.
      if (callback !== redirectUri) {
        query.set("resource", resource);
        const generic = await oauth.validateAuthorizeRequest(query); assert.ok(generic.ok);
        assert.equal(generic.request.scope, "read estimate");
        assert.match(await renderConsent(query), /connected bank feed/);
        assert.match(await renderConsent(query), /Start AI estimates/);
        const code = new URL(await oauth.approveAuthorization({ tenantId: a.id, userId: "oauth-admin", request: generic.request, now })).searchParams.get("code")!;
        await assert.rejects(oauth.exchangeAuthorizationCode({ ...input, code }, now), /another resource/);
        const genericTokens = await oauth.exchangeAuthorizationCode({ ...input, code, resource }, now);
        assert.equal((await rpc(genericTokens.access_token, "tools/list")).body.result.tools.length, 26);
        assert.equal((await openaiRpc(genericTokens.access_token)).status, 401, "generic token cannot enter the OpenAI resource");
        await assert.rejects(oauth.refreshAccessToken({ refreshToken: genericTokens.refresh_token, clientId: client.client_id, resource: openaiResource }, now), /another resource/);
      }
    }


    // Real native session + route guards: revocation must stay available after billing stops.
    const { signSessionToken, SESSION_COOKIE } = await import("../../lib/session-token");
    const { DELETE } = await import("../../app/api/admin/integrations/oauth/connections/[id]/route");
    const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external.js");
    const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external.js");
    const { RequestCookies } = await import("next/dist/compiled/@edge-runtime/cookies");
    await prismaUnsafe.userSession.create({ data: { id: "oauth-session", tenantId: a.id, userId: "oauth-admin", email: "admin@a.test", expiresAt: new Date(Date.now() + 86_400_000) } });
    const cookie = await signSessionToken({ sid: "oauth-session", uid: "oauth-admin", tid: a.id, email: "admin@a.test", tv: 0 }, process.env.SESSION_SECRET);
    const disconnect = (id: string, origin = "https://production-engine.test", authenticated = true) =>
      workAsyncStorage.run({ route: "/api/admin/integrations/oauth/connections/[id]" } as never, () =>
        workUnitAsyncStorage.run({ type: "private-cache", phase: "action", cookies: new RequestCookies(new Headers(authenticated ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {})) } as never, () =>
          DELETE(new Request(`https://production-engine.test/api/admin/integrations/oauth/connections/${id}`, { method: "DELETE", headers: { Origin: origin } }), { params: Promise.resolve({ id }) }),
        ),
      );
    const protectedPair = await link();
    const protectedId = (await oauth.authenticateOAuthAccessToken(protectedPair.access_token))!.tokenId;
    assert.equal((await disconnect(protectedId, "https://evil.test")).status, 403);
    assert.equal((await disconnect(protectedId, "https://production-engine.test", false)).status, 401);
    await prismaUnsafe.membership.updateMany({ where: { tenantId: a.id, clerkUserId: "oauth-admin" }, data: { role: "MEMBER" } });
    assert.equal((await disconnect(protectedId)).status, 403);
    await prismaUnsafe.membership.updateMany({ where: { tenantId: a.id, clerkUserId: "oauth-admin" }, data: { role: "ADMIN" } });
    await prismaUnsafe.userSession.update({ where: { id: "oauth-session" }, data: { revokedAt: now } });
    assert.equal((await disconnect(protectedId)).status, 401);
    await prismaUnsafe.userSession.update({ where: { id: "oauth-session" }, data: { revokedAt: null, expiresAt: new Date(now.getTime() - 1000) } });
    assert.equal((await disconnect(protectedId)).status, 401);
    await prismaUnsafe.userSession.update({ where: { id: "oauth-session" }, data: { expiresAt: new Date(now.getTime() + 86_400_000) } });
    assert.ok(await oauth.authenticateOAuthAccessToken(protectedPair.access_token), "rejected disconnects do not revoke the grant");
    const foreignCode = new URL(await oauth.approveAuthorization({ tenantId: b.id, userId: "oauth-other", request: checked.request })).searchParams.get("code")!;
    const foreignPair = await oauth.exchangeAuthorizationCode(codeInput(foreignCode));
    const foreignId = (await oauth.authenticateOAuthAccessToken(foreignPair.access_token))!.tokenId;
    assert.equal((await disconnect(foreignId)).status, 404);
    assert.ok(await oauth.authenticateOAuthAccessToken(foreignPair.access_token));
    for (const status of ["SUSPENDED", "CANCELED"] as const) {
      const billingPair = await link();
      const billingId = (await oauth.authenticateOAuthAccessToken(billingPair.access_token))!.tokenId;
      await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status } });
      assert.equal((await disconnect(billingId)).status, 200, status);
      assert.equal(await oauth.authenticateOAuthAccessToken(billingPair.access_token), null);
      await assert.rejects(oauth.refreshAccessToken(refreshInput(billingPair.refresh_token)));
      // A lapsed plan cannot connect again until it is active.
      await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status: "ACTIVE" } });
    }

    const tokenForm = new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, redirect_uri: redirectUri, resource, code: await mintCode(), code_verifier: verifier });
    tokenForm.append("code", "duplicate");
    assert.equal((await tokenPost(new Request("https://production-engine.test/api/oauth/token", { method: "POST", body: tokenForm }))).status, 400);
  } finally {
    await db.stop();
  }
});
