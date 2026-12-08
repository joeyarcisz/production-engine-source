/**
 * Connecting Claude by signing in (lib/oauth/server.ts), end to end: client
 * registration limited to ChatGPT, Claude, Cursor / Grok Bot, and loopback
 * redirects, authorization requests checked before anything is shown, PKCE,
 * one-time codes (a replay ends the connection), refresh-token rotation, and
 * the real /api/mcp route answering only a live connection of a current owner
 * or admin, only with that workspace.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

import { startDatabase } from "./helpers/ephemeral-db";

const ISSUER = "https://pe.test";
const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const CHATGPT_CALLBACK = "https://chatgpt.com/connector_platform_oauth_redirect";
const CURSOR_APEX_CALLBACK = "https://cursor.com/oauth/callback";
const CURSOR_AGENTS_CALLBACK = "https://www.cursor.com/agents/mcp/oauth/callback";
const CURSOR_BOT_CALLBACK = "https://www.cursor.com/bot/mcp/oauth/callback";
const CURSOR_SCHEME_CALLBACK = "cursor://anysphere.cursor-mcp/oauth/callback";

function pkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

test("only ChatGPT, Claude, Cursor/Grok Bot, and loopback addresses can be registered as redirect URIs", async () => {
  process.env.NEXT_PUBLIC_APP_URL = ISSUER;
  const { isAllowedRedirectUri } = await import("../../lib/oauth/server");
  assert.equal(isAllowedRedirectUri(CLAUDE_CALLBACK), true);
  assert.equal(isAllowedRedirectUri("https://claude.com/api/mcp/auth_callback"), true);
  assert.equal(isAllowedRedirectUri("http://localhost:53682/callback"), true);
  assert.equal(isAllowedRedirectUri("http://127.0.0.1:9000/cb"), true);
  assert.equal(isAllowedRedirectUri("https://evil.example/callback"), false);
  assert.equal(isAllowedRedirectUri("https://claude.ai.evil.example/cb"), false);
  assert.equal(isAllowedRedirectUri("http://claude.ai/api/mcp/auth_callback"), false, "https only off loopback");
  assert.equal(isAllowedRedirectUri("https://claude.ai/cb#frag"), false);
  assert.equal(isAllowedRedirectUri("https://user:pw@claude.ai/cb"), false);
  assert.equal(isAllowedRedirectUri("javascript:alert(1)"), false);
  assert.equal(isAllowedRedirectUri("https://claude.ai/some/other/page"), false, "the Claude callback path is pinned");
  assert.equal(isAllowedRedirectUri("https://claude.ai:8443/api/mcp/auth_callback"), false);
  assert.equal(isAllowedRedirectUri(CHATGPT_CALLBACK), true);
  assert.equal(isAllowedRedirectUri("https://chatgpt.com/api/mcp/auth_callback"), false, "each host keeps its own path");
  assert.equal(isAllowedRedirectUri("https://claude.ai/connector_platform_oauth_redirect"), false);
  assert.equal(isAllowedRedirectUri(`${CHATGPT_CALLBACK}?next=/x`), false);

  assert.equal(isAllowedRedirectUri(CURSOR_APEX_CALLBACK), true, "Cursor hosted MCP has used the apex /oauth/callback");
  assert.equal(isAllowedRedirectUri(CURSOR_AGENTS_CALLBACK), true, "Cursor docs name the agents callback");
  assert.equal(isAllowedRedirectUri(CURSOR_BOT_CALLBACK), true, "Cursor has also registered a /bot/ callback");
  assert.equal(isAllowedRedirectUri(CURSOR_SCHEME_CALLBACK), true, "desktop MCP still registers cursor://");
  assert.equal(isAllowedRedirectUri("https://mcp.cursor.sh/oauth/callback"), true);
  assert.equal(isAllowedRedirectUri("https://cursor.sh/oauth/callback"), true);
  assert.equal(isAllowedRedirectUri("http://localhost:8787/callback"), true, "Cursor desktop loopback is already allowed");
  assert.equal(isAllowedRedirectUri("https://cursor.com.evil.example/oauth/callback"), false, "suffix hosts are not Cursor");
  assert.equal(isAllowedRedirectUri("https://notcursor.com/oauth/callback"), false);
  assert.equal(isAllowedRedirectUri("https://evilcursor.com/oauth/callback"), false);
  assert.equal(isAllowedRedirectUri("http://cursor.com/oauth/callback"), false, "Cursor web callbacks are https only");
  assert.equal(isAllowedRedirectUri("https://cursor.com:8443/oauth/callback"), false);
  assert.equal(isAllowedRedirectUri("https://cursor.com./oauth/callback"), false, "trailing-dot hosts are not exact");
  assert.equal(isAllowedRedirectUri("https://cursor.com/oauth/callback?next=/x"), false, "query strings are not an open redirect");
  assert.equal(isAllowedRedirectUri("https://user:pw@cursor.com/oauth/callback"), false);
  assert.equal(isAllowedRedirectUri("https://cursor.com/oauth/callback#frag"), false);
  assert.equal(isAllowedRedirectUri("cursor://anysphere.cursor-mcp/oauth/callback#frag"), false);
  assert.equal(isAllowedRedirectUri("cursor:///oauth/callback"), false, "cursor:// needs a host");
});

test("a person can connect Claude by signing in, and only a live admin connection reads the workspace; ChatGPT uses the same sign-in", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the OAuth connector proof could not start a database; do not skip it in CI.");
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.NEXT_PUBLIC_APP_URL = ISSUER;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const oauth = await import("../../lib/oauth/server");
    const { POST } = await import("../../app/api/mcp/route");
    const metadataRoute = await import("../../app/api/oauth/metadata/route");
    const resourceRoute = await import("../../app/api/oauth/protected-resource/route");

    const a = await prismaUnsafe.tenant.create({ data: { slug: "oauth-a", status: "ACTIVE", planTier: "PRODUCTION", name: "Studio A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "oauth-b", status: "ACTIVE", name: "Studio B" } });
    await prismaUnsafe.membership.create({
      data: { tenantId: a.id, clerkUserId: "user-admin", email: "admin@a.test", role: "ADMIN" },
    });
    await prismaUnsafe.membership.create({
      data: { tenantId: b.id, clerkUserId: "user-b", email: "owner@b.test", role: "OWNER" },
    });

    // Discovery documents.
    const asMeta = await (await metadataRoute.GET()).json();
    assert.equal(asMeta.issuer, ISSUER);
    assert.equal(asMeta.authorization_endpoint, `${ISSUER}/oauth/authorize`);
    assert.deepEqual(asMeta.code_challenge_methods_supported, ["S256"]);
    const prMeta = await (await resourceRoute.GET()).json();
    assert.equal(prMeta.resource, `${ISSUER}/api/mcp`);
    assert.deepEqual(prMeta.authorization_servers, [ISSUER]);

    // Registration.
    await assert.rejects(
      oauth.registerClient({ client_name: "Phish", redirect_uris: ["https://evil.example/cb"] }),
      (error: unknown) =>
        error instanceof oauth.OAuthError &&
        error.error === "invalid_redirect_uri" &&
        error.description.includes("Grok Bot/Cursor"),
    );
    await assert.rejects(oauth.registerClient({ redirect_uris: [] }), oauth.OAuthError);
    const cursorClient = await oauth.registerClient({
      client_name: "Grok Bot",
      redirect_uris: [CURSOR_APEX_CALLBACK, CURSOR_AGENTS_CALLBACK, CURSOR_SCHEME_CALLBACK],
    });
    assert.deepEqual(cursorClient.redirect_uris, [CURSOR_APEX_CALLBACK, CURSOR_AGENTS_CALLBACK, CURSOR_SCHEME_CALLBACK]);
    const registered = await oauth.registerClient({ client_name: "Claude", redirect_uris: [CLAUDE_CALLBACK] });
    assert.equal(registered.token_endpoint_auth_method, "none");
    const clientId = registered.client_id;

    // Authorization requests are checked before anything is shown.
    const { verifier, challenge } = pkcePair();
    const base = {
      client_id: clientId,
      redirect_uri: CLAUDE_CALLBACK,
      response_type: "code",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "st-1",
      resource: `${ISSUER}/api/mcp`,
    };
    const check = (overrides: Record<string, string | undefined>) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries({ ...base, ...overrides })) if (value !== undefined) params.set(key, value);
      return oauth.validateAuthorizeRequest(params);
    };
    assert.equal((await check({ client_id: "pec_unknown" })).ok, false);
    assert.equal((await check({ redirect_uri: "https://claude.ai/other" })).ok, false);
    assert.equal((await check({ code_challenge_method: "plain" })).ok, false);
    assert.equal((await check({ code_challenge: undefined })).ok, false);
    assert.equal((await check({ response_type: "token" })).ok, false);
    assert.equal((await check({ resource: "https://elsewhere.test/api/mcp" })).ok, false);
    assert.equal((await check({ resource: `${ISSUER}/api/mcp/` })).ok, true, "a trailing slash names the same server");
    const valid = await check({});
    assert.ok(valid.ok);
    if (!valid.ok) return;
    assert.equal(valid.request.clientName, "Claude");
    assert.equal(valid.request.scope, "read", "no scope asked for means read alone");

    // Scopes: read is always included, estimate is opt-in, anything else is refused.
    const scoped = async (scope: string) => {
      const result = await check({ scope });
      return result.ok ? result.request.scope : null;
    };
    assert.equal(await scoped("read estimate"), "read estimate");
    assert.equal(await scoped("estimate"), "read estimate");
    assert.equal(await scoped("estimate read"), "read estimate");
    assert.equal(await scoped("read write"), null);

    // Deny sends the person back with access_denied and nothing else.
    const denied = new URL(oauth.denyRedirect(valid.request));
    assert.equal(denied.searchParams.get("error"), "access_denied");
    assert.equal(denied.searchParams.get("state"), "st-1");
    assert.equal(denied.searchParams.get("code"), null);

    // Allow: a one-time code on the registered callback, with state and iss.
    const approve = async (request = valid.request, now?: Date) => {
      const url = new URL(await oauth.approveAuthorization({ tenantId: a.id, userId: "user-admin", request, now }));
      assert.equal(`${url.origin}${url.pathname}`, CLAUDE_CALLBACK);
      assert.equal(url.searchParams.get("state"), "st-1");
      assert.equal(url.searchParams.get("iss"), ISSUER);
      return url.searchParams.get("code")!;
    };
    const code = await approve();
    const stored = await prismaUnsafe.oAuthGrant.findFirstOrThrow({ where: { tenantId: a.id } });
    assert.notEqual(stored.codeHash, code, "only a hash of the code is stored");

    const exchange = (overrides: Partial<Parameters<typeof oauth.exchangeAuthorizationCode>[0]> = {}) =>
      oauth.exchangeAuthorizationCode({
        code,
        clientId,
        redirectUri: CLAUDE_CALLBACK,
        codeVerifier: verifier,
        resource: `${ISSUER}/api/mcp`,
        ...overrides,
      });
    const isInvalidGrant = (error: unknown) => error instanceof oauth.OAuthError && error.error === "invalid_grant";
    await assert.rejects(exchange({ codeVerifier: pkcePair().verifier }), isInvalidGrant);
    await assert.rejects(exchange({ clientId: "pec_someone_else" }), isInvalidGrant);
    await assert.rejects(exchange({ redirectUri: "http://localhost:1/cb" }), isInvalidGrant);
    const first = await exchange();
    assert.ok(first.access_token.startsWith("peo_"));
    assert.equal(first.token_type, "Bearer");
    assert.equal(first.scope, "read");

    // The MCP route: no token names where to sign in; a connection token reads its own workspace.
    let seq = 0;
    const rpc = async (bearer: string | null, method = "tools/call", params: unknown = { name: "whoami", arguments: {} }) => {
      const res = await POST(
        new Request("http://localhost/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
          body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method, params }),
        }),
      );
      return { status: res.status, challenge: res.headers.get("www-authenticate"), body: await res.json() };
    };
    const anonymous = await rpc(null);
    assert.equal(anonymous.status, 401);
    assert.match(anonymous.challenge ?? "", /resource_metadata="https:\/\/pe\.test\/\.well-known\/oauth-protected-resource\/api\/mcp"/);
    assert.doesNotMatch(anonymous.challenge ?? "", /invalid_token/);
    const bogus = await rpc("peo_" + "x".repeat(43));
    assert.equal(bogus.status, 401);
    assert.match(bogus.challenge ?? "", /error="invalid_token"/);

    const me = await rpc(first.access_token);
    assert.equal(me.status, 200);
    assert.equal(me.body.result.structuredContent.workspace.name, "Studio A");
    assert.equal(me.body.result.structuredContent.member.email, "admin@a.test");

    // A read connection lists no tool that writes; one approved for estimates adds exactly the estimate pair.
    type ListedTool = { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } };
    const toolsFor = async (bearer: string) => (await rpc(bearer, "tools/list", {})).body.result.tools as ListedTool[];
    const readTools = await toolsFor(first.access_token);
    assert.equal(readTools.length, 24, "the generic Claude read catalog is unchanged");
    assert.ok(readTools.every((tool) => tool.annotations.readOnlyHint && !tool.annotations.destructiveHint));
    assert.ok(readTools.some((tool) => tool.name === "daily_brief"));
    assert.ok(!readTools.some((tool) => tool.name === "start_estimate"));
    const estimateRequest = await check({ scope: "read estimate" });
    assert.ok(estimateRequest.ok);
    if (!estimateRequest.ok) return;
    const estimateTokens = await oauth.exchangeAuthorizationCode({
      code: await approve(estimateRequest.request),
      clientId,
      redirectUri: CLAUDE_CALLBACK,
      codeVerifier: verifier,
      resource: `${ISSUER}/api/mcp`,
    });
    assert.equal(estimateTokens.scope, "read estimate");
    const estimateTools = await toolsFor(estimateTokens.access_token);
    assert.equal(estimateTools.length, 26, "the generic Claude estimate catalog is unchanged");
    assert.deepEqual(
      estimateTools.filter((tool) => !readTools.some((read) => read.name === tool.name)).map((tool) => tool.name).sort(),
      ["get_estimate", "start_estimate"],
    );
    // Directory policy: tool and parameter descriptions never name other tools or steer the model.
    const allNames = estimateTools.map((tool) => tool.name);
    for (const tool of estimateTools as unknown as { name: string; description: string; inputSchema: unknown }[]) {
      const text = `${tool.description} ${JSON.stringify(tool.inputSchema)}`;
      for (const other of allNames) {
        if (other !== tool.name) assert.ok(!new RegExp(`\\b${other}\\b`).test(text), `${tool.name} description names ${other}`);
      }
    }
    const start = estimateTools.find((tool) => tool.name === "start_estimate")!;
    assert.deepEqual([start.annotations.readOnlyHint, start.annotations.destructiveHint], [false, false]);
    // Leave the rest of this test with the single read connection it expects.
    await prismaUnsafe.oAuthGrant.deleteMany({ where: { tenantId: a.id, scope: "read estimate" } });

    // An expired access token is refused.
    assert.equal(await oauth.authenticateOAuthAccessToken(first.access_token, new Date(Date.now() + 2 * 60 * 60 * 1000)), null);

    // Refresh rotates both tokens; the old refresh and access tokens stop working.
    const second = await oauth.refreshAccessToken({ refreshToken: first.refresh_token, clientId });
    assert.notEqual(second.access_token, first.access_token);
    await assert.rejects(oauth.refreshAccessToken({ refreshToken: second.refresh_token, clientId: "pec_other" }), isInvalidGrant);
    assert.equal((await rpc(first.access_token)).status, 401);
    assert.equal((await rpc(second.access_token)).status, 200);

    // A demoted member's connection stops at once, and comes back with the role.
    await prismaUnsafe.membership.updateMany({ where: { clerkUserId: "user-admin" }, data: { role: "MEMBER" } });
    assert.equal((await rpc(second.access_token)).status, 401);
    await assert.rejects(oauth.refreshAccessToken({ refreshToken: second.refresh_token, clientId }), isInvalidGrant);
    await prismaUnsafe.membership.updateMany({ where: { clerkUserId: "user-admin" }, data: { role: "ADMIN" } });
    assert.equal((await rpc(second.access_token)).status, 200);

    // A workspace whose plan lapses loses the connection, and gets it back on paying.
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status: "SUSPENDED" } });
    assert.equal((await rpc(second.access_token)).status, 401);
    await assert.rejects(oauth.refreshAccessToken({ refreshToken: second.refresh_token, clientId }), isInvalidGrant);
    await assert.rejects(
      oauth.approveAuthorization({ tenantId: a.id, userId: "user-admin", request: valid.request }),
      isInvalidGrant,
      "a lapsed workspace cannot approve a new connection",
    );
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status: "TRIALING" } });
    assert.equal((await rpc(second.access_token)).status, 200, "a free trial connects");
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { status: "ACTIVE" } });

    // The connector comes with every paid plan. A Free workspace keeps the
    // connection on file but cannot use, refresh or approve one until it moves up.
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { planTier: "FREE", status: "FREE", stripeSubscriptionId: null } });
    assert.equal((await rpc(second.access_token)).status, 401);
    await assert.rejects(oauth.refreshAccessToken({ refreshToken: second.refresh_token, clientId }), isInvalidGrant);
    await assert.rejects(
      oauth.approveAuthorization({ tenantId: a.id, userId: "user-admin", request: valid.request }),
      (error: unknown) => isInvalidGrant(error) && (error as Error & { description: string }).description === oauth.CONNECTOR_PLAN_MESSAGE,
      "a Free workspace is told the connector comes with the Production Engine plan",
    );
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { planTier: "SOLO", status: "ACTIVE", stripeSubscriptionId: "sub_oauth_a" } });
    assert.equal((await rpc(second.access_token)).status, 200, "it works again on Production Engine");
    await prismaUnsafe.tenant.update({ where: { id: a.id }, data: { planTier: "PRODUCTION", stripeSubscriptionId: null } });

    // Connections are listed per workspace and can be disconnected.
    const listA = await withTenant({ tenantId: a.id }, () => oauth.listOAuthConnections());
    assert.equal(listA.length, 1);
    assert.equal(listA[0].clientName, "Claude");
    assert.equal(listA[0].connectedByEmail, "admin@a.test");
    assert.deepEqual(await withTenant({ tenantId: b.id }, () => oauth.listOAuthConnections()), []);
    assert.equal(await withTenant({ tenantId: b.id }, () => oauth.revokeOAuthConnection(listA[0].id, "user-b")), false,
      "another workspace cannot disconnect it");
    assert.equal(await withTenant({ tenantId: a.id }, () => oauth.revokeOAuthConnection(listA[0].id, "user-admin")), true);
    assert.equal((await rpc(second.access_token)).status, 401);
    await assert.rejects(oauth.refreshAccessToken({ refreshToken: second.refresh_token, clientId }), isInvalidGrant);

    // A replayed code ends the connection it made.
    const replayCode = await approve();
    const replayed = await oauth.exchangeAuthorizationCode({
      code: replayCode, clientId, redirectUri: CLAUDE_CALLBACK, codeVerifier: verifier, resource: null,
    });
    assert.equal((await rpc(replayed.access_token)).status, 200);
    await assert.rejects(
      oauth.exchangeAuthorizationCode({ code: replayCode, clientId, redirectUri: CLAUDE_CALLBACK, codeVerifier: verifier, resource: null }),
      isInvalidGrant,
    );
    assert.equal((await rpc(replayed.access_token)).status, 401);

    // Presenting a refresh token that was already rotated away ends the connection.
    const reuseCode = await approve();
    const reuseFirst = await oauth.exchangeAuthorizationCode({
      code: reuseCode, clientId, redirectUri: CLAUDE_CALLBACK, codeVerifier: verifier, resource: null,
    });
    const reuseSecond = await oauth.refreshAccessToken({ refreshToken: reuseFirst.refresh_token, clientId });
    assert.equal((await rpc(reuseSecond.access_token)).status, 200);
    await assert.rejects(oauth.refreshAccessToken({ refreshToken: reuseFirst.refresh_token, clientId }), isInvalidGrant);
    assert.equal((await rpc(reuseSecond.access_token)).status, 401, "the whole connection ends");
    await assert.rejects(oauth.refreshAccessToken({ refreshToken: reuseSecond.refresh_token, clientId }), isInvalidGrant);

    // A code older than ten minutes is refused.
    const staleCode = await approve(valid.request, new Date(Date.now() - 11 * 60 * 1000));
    await assert.rejects(
      oauth.exchangeAuthorizationCode({ code: staleCode, clientId, redirectUri: CLAUDE_CALLBACK, codeVerifier: verifier, resource: null }),
      isInvalidGrant,
    );

    // ChatGPT: the same sign-in, through its fixed client, with production records only.
    {
      const { CHATGPT_TOOL_NAMES } = await import("../../lib/mcp/chatgpt");

      const tenant = await prismaUnsafe.tenant.create({ data: { slug: "oauth-gpt", status: "ACTIVE", name: "Studio GPT" } });
      await prismaUnsafe.membership.create({
        data: { tenantId: tenant.id, clerkUserId: "user-gpt", email: "owner@gpt.test", role: "OWNER" },
      });

      // The migration created the fixed client with ChatGPT's callback only.
      const client = await prismaUnsafe.oAuthClient.findUniqueOrThrow({ where: { id: oauth.CHATGPT_CLIENT_ID } });
      assert.deepEqual(client.redirectUris, [CHATGPT_CALLBACK]);

      const { verifier, challenge } = pkcePair();
      const params = (redirectUri: string) =>
        new URLSearchParams({
          client_id: oauth.CHATGPT_CLIENT_ID,
          redirect_uri: redirectUri,
          response_type: "code",
          code_challenge: challenge,
          code_challenge_method: "S256",
          state: "gpt-1",
          scope: "read",
          resource: `${ISSUER}/api/mcp`,
        });
      assert.equal((await oauth.validateAuthorizeRequest(params(CLAUDE_CALLBACK))).ok, false, "the fixed client cannot redirect to Claude");
      const valid = await oauth.validateAuthorizeRequest(params(CHATGPT_CALLBACK));
      assert.ok(valid.ok);
      if (!valid.ok) throw new Error("unreachable");
      assert.equal(valid.request.clientName, "ChatGPT");
      const greedy = params(CHATGPT_CALLBACK);
      greedy.set("scope", "read estimate");
      const greedyCheck = await oauth.validateAuthorizeRequest(greedy);
      assert.ok(greedyCheck.ok && greedyCheck.request.scope === "read", "ChatGPT asking for every scope still gets read alone");

      const callback = new URL(await oauth.approveAuthorization({ tenantId: tenant.id, userId: "user-gpt", request: valid.request }));
      assert.equal(`${callback.origin}${callback.pathname}`, CHATGPT_CALLBACK);
      const tokens = await oauth.exchangeAuthorizationCode({
        code: callback.searchParams.get("code")!,
        clientId: oauth.CHATGPT_CLIENT_ID,
        redirectUri: CHATGPT_CALLBACK,
        codeVerifier: verifier,
        resource: `${ISSUER}/api/mcp`,
      });

      let gptSeq = 0;
      const gptRpc = async (method: string, params: unknown) => {
        const res = await POST(
          new Request("http://localhost/api/mcp", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.access_token}` },
            body: JSON.stringify({ jsonrpc: "2.0", id: ++gptSeq, method, params }),
          }),
        );
        return { status: res.status, body: await res.json() };
      };
      const listed = await gptRpc("tools/list", {});
      assert.equal(listed.status, 200);
      const names = listed.body.result.tools.map((tool: { name: string }) => tool.name).sort();
      assert.deepEqual(names, [...CHATGPT_TOOL_NAMES].sort());
      assert.ok(!names.includes("list_bank_transactions"), "no bank feed over ChatGPT");
      assert.deepEqual(listed.body.result.tools[0].securitySchemes, [{ type: "oauth2", scopes: ["read"] }]);

      const me = await gptRpc("tools/call", { name: "whoami", arguments: {} });
      assert.equal(me.body.result.structuredContent.workspace.name, "Studio GPT");
      const bank = await gptRpc("tools/call", { name: "get_cash_position", arguments: {} });
      assert.ok(bank.body.error || bank.body.result?.isError, "a tool outside the ChatGPT list is refused");
    }
  } finally {
    await db.stop();
  }
});

test("signing up mid-connect returns to the waiting connection, and names no other destination", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync("app/api/auth/signup/verify/route.ts", "utf8");
  // The only places a confirmed signup is sent, all fixed paths: the waiting
  // connection first, then /pricing for a workspace that has not paid yet.
  const redirects = [...route.matchAll(/redirect: (connecting \? "[^"]+" : (?:awaitingPayment \? "[^"]+" : )?"[^"]+"|"[^"]+")/g)].map((m) => m[1]);
  assert.ok(
    redirects.includes('connecting ? "/oauth/continue" : awaitingPayment ? "/pricing" : "/app/getting-started"'),
    redirects.join(", "),
  );
  assert.match(route, /cookies\(\)\)\.get\(OAUTH_RESUME_COOKIE\)/);
  // The waiting request must be visible to the signup API, not only under /oauth.
  const { oauthResumeCookieOptions } = await import("../../lib/oauth/resume-cookie");
  assert.equal(oauthResumeCookieOptions.path, "/");
  assert.equal(oauthResumeCookieOptions.httpOnly, true);
});
