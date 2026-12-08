import { prisma } from "@/lib/prisma";
import { encryptCredentials } from "@/lib/mcp-credentials";
import { validRemoteUrl } from "@/lib/system-access";

type McpConnectionUpdate = {
  name?: unknown;
  serverUrl?: unknown;
  transport?: unknown;
  bearerToken?: unknown;
};

function connectionView(row: {
  id: string;
  name: string;
  slug: string;
  transport: string;
  serverUrl: string | null;
  authType: string;
  status: string;
  lastError: string | null;
  lastTestedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    transport: row.transport,
    serverUrl: row.serverUrl,
    authType: row.authType,
    status: row.status,
    lastError: row.lastError,
    lastConnectedAt: row.lastTestedAt,
    createdAt: row.createdAt,
  };
}

export async function updateMcpConnection(
  id: string,
  body: McpConnectionUpdate,
) {
  const owned = await prisma.tenantIntegration.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!owned) return { outcome: "not_found" as const };

  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) {
    data.name = body.name.trim();
  }
  if (typeof body.serverUrl === "string" && body.serverUrl.trim()) {
    const serverUrl = body.serverUrl.trim();
    if (!validRemoteUrl(serverUrl)) {
      return { outcome: "invalid_url" as const };
    }
    data.serverUrl = serverUrl;
  }
  if (body.transport && !["http", "sse"].includes(String(body.transport))) {
    return { outcome: "invalid_transport" as const };
  }
  if (body.transport) data.transport = body.transport;
  if (typeof body.bearerToken === "string" && body.bearerToken.trim()) {
    data.encryptedCredentials = encryptCredentials({
      bearerToken: body.bearerToken.trim(),
    });
  }
  if (Object.keys(data).length === 0) {
    return { outcome: "no_updates" as const };
  }

  const row = await prisma.tenantIntegration.update({
    where: { id },
    data,
    select: {
      id: true,
      name: true,
      slug: true,
      transport: true,
      serverUrl: true,
      authType: true,
      status: true,
      lastError: true,
      lastTestedAt: true,
      createdAt: true,
    },
  });
  return { outcome: "updated" as const, connection: connectionView(row) };
}

export async function deleteMcpConnection(id: string) {
  const owned = await prisma.tenantIntegration.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!owned) return { outcome: "not_found" as const };
  await prisma.tenantIntegration.delete({ where: { id } });
  return { outcome: "deleted" as const };
}
