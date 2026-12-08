import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("MCP connection detail exposes the donor update and delete contract", () => {
  const route = read("app/api/admin/integrations/mcp/[id]/route.ts");
  const helper = read("lib/mcp-connection-detail.ts");

  assert.match(route, /requireSystemAdmin\(\)/);
  assert.match(route, /updateMcpConnection\(id, body\)/);
  assert.match(route, /deleteMcpConnection\(id\)/);
  assert.match(route, /export const PATCH = withTenantRoute\(PATCHInner\)/);
  assert.match(route, /export const DELETE = withTenantRoute\(DELETEInner\)/);
  assert.match(route, /Server URL must use https/);
  assert.match(route, /Transport must be 'http' or 'sse'/);
  assert.match(route, /No updates supplied/);
  assert.match(helper, /encryptCredentials\(\{\s*bearerToken:/);
  assert.match(helper, /lastConnectedAt: row\.lastTestedAt/);
});

test("MCP connection detail is tenant isolated and rotates encrypted credentials", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.MCP_CREDENTIAL_KEY = Buffer.alloc(32, 7).toString("base64");

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { _resetKeyCacheForTests, decryptCredentials } =
      await import("../../lib/mcp-credentials");
    const { deleteMcpConnection, updateMcpConnection } =
      await import("../../lib/mcp-connection-detail");
    _resetKeyCacheForTests();

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "mcp-detail-a", name: "MCP Detail A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "mcp-detail-b", name: "MCP Detail B" },
    });
    const connectionA = await prismaUnsafe.tenantIntegration.create({
      data: {
        tenantId: tenantA.id,
        name: "Old A",
        slug: "old-a",
        provider: "custom",
        serverUrl: "https://old-a.example.com",
        authType: "bearer",
      },
    });
    const connectionB = await prismaUnsafe.tenantIntegration.create({
      data: {
        tenantId: tenantB.id,
        name: "Old B",
        slug: "old-b",
        provider: "custom",
        serverUrl: "https://old-b.example.com",
      },
    });
    const asA = <T>(work: () => Promise<T>) =>
      withTenant({ tenantId: tenantA.id }, work);

    const updated = await asA(() =>
      updateMcpConnection(connectionA.id, {
        name: "  Camera MCP  ",
        serverUrl: " https://camera.example.com/mcp ",
        transport: "sse",
        bearerToken: " rotated-secret ",
      }),
    );
    assert.equal(updated.outcome, "updated");
    if (updated.outcome === "updated") {
      assert.equal(updated.connection.name, "Camera MCP");
      assert.equal(updated.connection.serverUrl, "https://camera.example.com/mcp");
      assert.equal(updated.connection.transport, "sse");
      assert.equal("encryptedCredentials" in updated.connection, false);
    }
    const storedA = await prismaUnsafe.tenantIntegration.findUniqueOrThrow({
      where: { id: connectionA.id },
    });
    assert.equal(
      decryptCredentials(storedA.encryptedCredentials!).bearerToken,
      "rotated-secret",
    );
    assert.equal(
      (await asA(() => updateMcpConnection(connectionB.id, { name: "Intrusion" }))).outcome,
      "not_found",
    );
    assert.equal(
      (await asA(() => updateMcpConnection(connectionA.id, {}))).outcome,
      "no_updates",
    );
    assert.equal(
      (await asA(() => updateMcpConnection(connectionA.id, { serverUrl: "http://unsafe.test" }))).outcome,
      "invalid_url",
    );
    assert.equal(
      (await asA(() => updateMcpConnection(connectionA.id, { transport: "stdio" }))).outcome,
      "invalid_transport",
    );
    assert.equal((await asA(() => deleteMcpConnection(connectionB.id))).outcome, "not_found");
    assert.equal(
      (await prismaUnsafe.tenantIntegration.findUniqueOrThrow({ where: { id: connectionB.id } })).name,
      "Old B",
    );
    assert.equal((await asA(() => deleteMcpConnection(connectionA.id))).outcome, "deleted");
  } finally {
    await db.stop();
  }
});
