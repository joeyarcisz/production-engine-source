/**
 * Intuit authorization errors, handled the way Intuit's app assessment
 * expects (lib/quickbooks.ts):
 *
 * - a 401 from the API forces one token refresh and one retry;
 * - invalid_grant on refresh (refresh token expired or revoked) drops the
 *   connection, clears the tokens and records why;
 * - a 5xx on refresh is transient and leaves the connection alone;
 * - every non-2xx logs intuit_tid with status and path;
 * - a token error carries status, Intuit's error code and intuit_tid, and
 *   never a token.
 *
 * Real tenant-scoped Prisma on pglite; only global fetch is mocked.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

type Handler = (url: string, init?: RequestInit) => Response;

test("QuickBooks authorization errors", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.QUICKBOOKS_ENCRYPTION_KEY = "test-only-key-with-enough-entropy";
  process.env.QUICKBOOKS_CLIENT_ID = "test-client-id";
  process.env.QUICKBOOKS_CLIENT_SECRET = "test-client-secret";

  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  let handler: Handler = () => { throw new Error("no handler"); };
  const calls: Array<{ url: string; auth: string | null }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const headers = new Headers(init?.headers);
    calls.push({ url, auth: headers.get("Authorization") });
    return handler(url, init);
  }) as typeof fetch;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => { logged.push(args); };

  try {
    const { prisma } = await import("../../lib/prisma");
    const qb = await import("../../lib/quickbooks");
    let n = 0;

    async function seed() {
      const tenant = await prisma.tenant.create({ data: { slug: `qb-auth-${++n}`, name: `QB Auth ${n}`, status: "ACTIVE" } });
      await withTenant({ tenantId: tenant.id, writable: true }, () =>
        prisma.quickBooksConnection.create({
          data: {
            tenantId: tenant.id, realmId: "realm-1", connected: true,
            accessTokenEncrypted: qb.encryptQuickBooksSecret("OLD-ACCESS-TOKEN"),
            refreshTokenEncrypted: qb.encryptQuickBooksSecret("SECRET-REFRESH-TOKEN"),
            accessTokenExpiresAt: new Date(Date.now() + 3600_000),
            refreshTokenExpiresAt: new Date(Date.now() + 86_400_000),
          },
        }),
      );
      return tenant.id;
    }
    const as = <T>(tenantId: string, fn: () => Promise<T>) => withTenant({ tenantId, writable: true }, fn);
    const row = (tenantId: string) => as(tenantId, () => prisma.quickBooksConnection.findFirstOrThrow());
    const isToken = (url: string) => url.includes("oauth2/v1/tokens/bearer");
    const reset = () => { calls.length = 0; logged.length = 0; };

    await t.test("401 forces a refresh and one retry, which succeeds", async () => {
      const tenantId = await seed();
      reset();
      handler = (url, init) => {
        if (isToken(url)) return Response.json({ access_token: "NEW-ACCESS-TOKEN", refresh_token: "NEW-REFRESH-TOKEN", expires_in: 3600, x_refresh_token_expires_in: 8_640_000 });
        const auth = new Headers(init?.headers).get("Authorization");
        if (auth === "Bearer OLD-ACCESS-TOKEN") return new Response("{}", { status: 401, headers: { intuit_tid: "tid-401-first" } });
        return Response.json({ ok: true });
      };
      const res = await as(tenantId, () => qb.qbRequest("/companyinfo/realm-1"));
      assert.equal(res.status, 200);
      const api = calls.filter((c) => !isToken(c.url));
      assert.deepEqual(api.map((c) => c.auth), ["Bearer OLD-ACCESS-TOKEN", "Bearer NEW-ACCESS-TOKEN"]);
      assert.equal(calls.filter((c) => isToken(c.url)).length, 1);
      const after = await row(tenantId);
      assert.equal(after.connected, true);
      assert.equal(after.disconnectReason, null);
      // intuit_tid logged with status and path for the non-2xx response.
      const line = logged.find((args) => JSON.stringify(args).includes("tid-401-first"));
      assert.ok(line, "intuit_tid was not logged");
      const text = JSON.stringify(line);
      assert.match(text, /401/);
      assert.match(text, /\/companyinfo\/realm-1/);
      assert.doesNotMatch(text, /ACCESS-TOKEN|REFRESH-TOKEN/);
    });

    await t.test("a second 401 marks the connection as needing reconnect", async () => {
      const tenantId = await seed();
      reset();
      handler = (url) => isToken(url)
        ? Response.json({ access_token: "NEW-ACCESS-TOKEN", refresh_token: "NEW-REFRESH-TOKEN", expires_in: 3600, x_refresh_token_expires_in: 8_640_000 })
        : new Response("{}", { status: 401, headers: { intuit_tid: "tid-401" } });
      const res = await as(tenantId, () => qb.qbRequest("/query?query=select"));
      assert.equal(res.status, 401);
      const after = await row(tenantId);
      assert.equal(after.connected, false);
      assert.equal(after.disconnectReason, qb.QB_DISCONNECT_UNAUTHORIZED);
      assert.equal(after.accessTokenEncrypted, null);
      assert.equal(after.refreshTokenEncrypted, null);
    });

    await t.test("invalid_grant on refresh disconnects with a reason, and the error carries no token", async () => {
      const tenantId = await seed();
      reset();
      handler = () => new Response(JSON.stringify({ error: "invalid_grant", error_description: "Token SECRET-REFRESH-TOKEN invalid" }), { status: 400, headers: { intuit_tid: "tid-grant" } });
      const connection = await row(tenantId);
      assert.equal(await as(tenantId, () => qb.refreshAccessToken(connection)), false);
      const after = await row(tenantId);
      assert.equal(after.connected, false);
      assert.equal(after.disconnectReason, qb.QB_DISCONNECT_REFRESH_REVOKED);
      assert.equal(after.accessTokenEncrypted, null);
      assert.equal(after.refreshTokenEncrypted, null);
      assert.ok(logged.some((args) => JSON.stringify(args).includes("tid-grant")), "intuit_tid was not logged");
      assert.ok(logged.every((args) => !JSON.stringify(args).includes("SECRET-REFRESH-TOKEN")));

      await assert.rejects(qb.exchangeCodeForTokens("SECRET-AUTH-CODE"), (error: unknown) => {
        assert.ok(error instanceof qb.QuickBooksTokenError);
        assert.equal(error.status, 400);
        assert.equal(error.intuitError, "invalid_grant");
        assert.equal(error.intuitTid, "tid-grant");
        const text = `${error.message} ${JSON.stringify(error)} ${error.stack}`;
        assert.doesNotMatch(text, /SECRET-REFRESH-TOKEN|SECRET-AUTH-CODE|test-client-secret/);
        return true;
      });
    });

    await t.test("a 500 on refresh does not disconnect", async () => {
      const tenantId = await seed();
      reset();
      handler = () => new Response("upstream down", { status: 500, headers: { intuit_tid: "tid-500" } });
      const connection = await row(tenantId);
      assert.equal(await as(tenantId, () => qb.refreshAccessToken(connection)), false);
      const after = await row(tenantId);
      assert.equal(after.connected, true);
      assert.equal(after.disconnectReason, null);
      assert.notEqual(after.refreshTokenEncrypted, null);
      assert.ok(logged.some((args) => JSON.stringify(args).includes("tid-500")));
    });

    await t.test("a network error on refresh does not disconnect", async () => {
      const tenantId = await seed();
      handler = () => { throw new TypeError("fetch failed"); };
      const connection = await row(tenantId);
      assert.equal(await as(tenantId, () => qb.refreshAccessToken(connection)), false);
      assert.equal((await row(tenantId)).connected, true);
    });

    await prisma.$disconnect();
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
    await db.stop();
  }
});
