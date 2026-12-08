import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("MCP token refresh keeps the donor cron and schedule contract", () => {
  const route = read("app/api/cron/mcp-token-refresh/route.ts");
  const vercel = read("vercel.json");
  assert.match(route, /export const maxDuration = 300/);
  assert.match(route, /verifyCronSecret\(request\)/);
  assert.match(route, /refreshDueMcpTokens\(\)/);
  assert.match(vercel, /"path": "\/api\/cron\/mcp-token-refresh"[\s\S]*"schedule": "\*\/30 \* \* \* \*"/);
});

test("MCP token refresh isolates tenants and preserves all donor outcomes", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.MCP_CREDENTIAL_KEY = Buffer.alloc(32, 9).toString("base64");
  process.env.GOOGLE_OAUTH_CLIENT_ID = "google-client";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "google-secret";
  process.env.VIMEO_OAUTH_CLIENT_ID = "vimeo-client";
  process.env.VIMEO_OAUTH_CLIENT_SECRET = "vimeo-secret";
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { _resetKeyCacheForTests, decryptCredentials, encryptCredentials } =
      await import("../../lib/mcp-credentials");
    const { refreshDueMcpTokens } =
      await import("../../lib/mcp-token-refresh");
    _resetKeyCacheForTests();
    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "mcp-refresh-a", name: "MCP Refresh A", status: "ACTIVE" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "mcp-refresh-b", name: "MCP Refresh B", status: "ACTIVE" },
    });
    const suspended = await prismaUnsafe.tenant.create({
      data: { slug: "mcp-refresh-s", name: "MCP Refresh S", status: "SUSPENDED" },
    });
    const expiresSoon = "2026-08-24T04:10:00.000Z";
    const createConnection = (tenantId: string, provider: string, refreshToken: string) =>
      prismaUnsafe.tenantIntegration.create({
        data: {
          tenantId,
          name: provider,
          slug: provider,
          provider,
          authType: "oauth",
          status: "connected",
          enabled: true,
          encryptedCredentials: encryptCredentials({
            accessToken: `old-${refreshToken}`,
            refreshToken,
            oauthScopes: ["scope.old"],
          }),
          metadata: { oauthProvider: provider, tokenExpiresAt: expiresSoon },
        },
      });
    const connectionA = await createConnection(tenantA.id, "google_drive", "refresh-a");
    const connectionB = await createConnection(tenantB.id, "vimeo", "refresh-b");
    const transientConnection = await createConnection(
      tenantA.id,
      "google_calendar",
      "refresh-network",
    );
    await createConnection(tenantB.id, "unknown-oauth", "refresh-unknown");
    const suspendedConnection = await createConnection(suspended.id, "google_calendar", "refresh-s");

    const requestedRefreshTokens: string[] = [];
    const fetcher: typeof fetch = async (_input, init) => {
      const body = new URLSearchParams(String(init?.body ?? ""));
      const refreshToken = body.get("refresh_token") ?? "";
      requestedRefreshTokens.push(refreshToken);
      if (refreshToken === "refresh-network") {
        throw new Error("temporary network failure");
      }
      if (refreshToken === "refresh-b") {
        return Response.json(
          { error: "invalid_grant", error_description: "revoked" },
          { status: 400 },
        );
      }
      return Response.json({
        access_token: "new-access-a",
        refresh_token: "new-refresh-a",
        expires_in: 3600,
        scope: "scope.one scope.two",
      });
    };
    const result = await refreshDueMcpTokens({
      now: new Date("2026-08-24T04:00:00.000Z"),
      fetcher,
    });
    assert.deepEqual(
      new Set(requestedRefreshTokens),
      new Set(["refresh-a", "refresh-b", "refresh-network"]),
    );
    assert.deepEqual(
      {
        refreshed: result.refreshed,
        permanentErrors: result.permanentErrors,
        transientErrors: result.transientErrors,
        skipped: result.skipped,
      },
      { refreshed: 1, permanentErrors: 1, transientErrors: 1, skipped: 1 },
    );
    const updatedA = await prismaUnsafe.tenantIntegration.findUniqueOrThrow({
      where: { id: connectionA.id },
    });
    assert.equal(decryptCredentials(updatedA.encryptedCredentials!).accessToken, "new-access-a");
    assert.equal(decryptCredentials(updatedA.encryptedCredentials!).refreshToken, "new-refresh-a");
    assert.equal(updatedA.status, "connected");
    const updatedB = await prismaUnsafe.tenantIntegration.findUniqueOrThrow({
      where: { id: connectionB.id },
    });
    assert.equal(updatedB.status, "error");
    assert.match(updatedB.lastError ?? "", /invalid_grant/);
    assert.equal(
      (await prismaUnsafe.tenantIntegration.findUniqueOrThrow({
        where: { id: transientConnection.id },
      })).status,
      "connected",
    );
    assert.equal(
      (await prismaUnsafe.tenantIntegration.findUniqueOrThrow({ where: { id: suspendedConnection.id } })).status,
      "connected",
    );
  } finally {
    await db.stop();
  }
});
