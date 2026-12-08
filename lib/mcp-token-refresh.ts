import type { Prisma } from "@prisma/client";
import {
  getOAuthIntegrationProvider,
  loadOAuthClientCredentials,
} from "@/lib/integrations/catalog";
import { integrationMetadata } from "@/lib/integrations/connection";
import { buildTokenRefreshRequest, parseOAuthScopes } from "@/lib/integrations/oauth";
import { decryptCredentials, encryptCredentials } from "@/lib/mcp-credentials";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";

const PERMANENT_ERRORS = new Set([
  "invalid_grant",
  "invalid_client",
  "unauthorized_client",
  "invalid_request",
]);

type Fetcher = typeof fetch;
type RefreshStatus =
  | "refreshed"
  | "permanent_error"
  | "transient_error"
  | "skipped";

type RefreshOutcome = {
  connectionId: string;
  providerId: string | null;
  status: RefreshStatus;
  message?: string;
};

type RefreshResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
};

function json(value: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function refreshOne(
  row: {
    id: string;
    provider: string;
    encryptedCredentials: Uint8Array<ArrayBuffer> | null;
    metadata: unknown;
  },
  fetcher: Fetcher,
  now: Date,
): Promise<RefreshOutcome> {
  const metadata = integrationMetadata(row.metadata);
  const providerId =
    typeof metadata.oauthProvider === "string"
      ? metadata.oauthProvider
      : row.provider;
  const base = { connectionId: row.id, providerId };
  const provider = getOAuthIntegrationProvider(providerId);
  if (!provider || !row.encryptedCredentials) {
    return { ...base, status: "skipped", message: "missing provider or creds" };
  }
  let client;
  try {
    client = loadOAuthClientCredentials(provider);
  } catch {
    return { ...base, status: "skipped", message: "missing client creds env" };
  }
  let stored;
  try {
    stored = decryptCredentials(row.encryptedCredentials);
  } catch {
    return { ...base, status: "skipped", message: "decrypt failed" };
  }
  if (!stored.refreshToken) {
    return { ...base, status: "skipped", message: "no refresh token stored" };
  }

  let response: RefreshResponse;
  let httpStatus: number;
  try {
    const tokenRequest = buildTokenRefreshRequest({
      provider,
      clientId: client.clientId,
      clientSecret: client.clientSecret,
      refreshToken: stored.refreshToken,
    });
    const result = await fetcher(tokenRequest.url, {
      method: "POST",
      headers: tokenRequest.headers,
      body: tokenRequest.body.toString(),
    });
    httpStatus = result.status;
    response = (await result.json().catch(() => ({}))) as RefreshResponse;
  } catch {
    return { ...base, status: "transient_error", message: "network error" };
  }
  if (httpStatus >= 500) {
    return { ...base, status: "transient_error", message: `5xx (${httpStatus})` };
  }
  if (!response.access_token) {
    const code = response.error ?? "unknown";
    if (!PERMANENT_ERRORS.has(code)) {
      return { ...base, status: "transient_error", message: code };
    }
    await prisma.tenantIntegration.update({
      where: { id: row.id },
      data: {
        status: "error",
        lastError: `Token refresh failed (${code}): ${
          response.error_description ?? "re-authentication required"
        }`,
      },
    });
    return { ...base, status: "permanent_error", message: code };
  }

  const expiresAt = new Date(now.getTime() + (response.expires_in ?? 3600) * 1000);
  const scopes = response.scope
    ? parseOAuthScopes(response.scope)
    : stored.oauthScopes;
  await prisma.tenantIntegration.update({
    where: { id: row.id },
    data: {
      encryptedCredentials: encryptCredentials({
        ...stored,
        accessToken: response.access_token,
        refreshToken: response.refresh_token ?? stored.refreshToken,
        ...(scopes ? { oauthScopes: scopes } : {}),
      }),
      status: "connected",
      enabled: true,
      lastTestedAt: now,
      lastError: null,
      metadata: json({
        ...metadata,
        grantedScopes: scopes ?? [],
        tokenExpiresAt: expiresAt.toISOString(),
        lastActivityAt: now.toISOString(),
      }),
    },
  });
  return { ...base, status: "refreshed" };
}

export async function refreshDueMcpTokens({
  now = new Date(),
  fetcher = fetch,
}: {
  now?: Date;
  fetcher?: Fetcher;
} = {}) {
  const deadline = new Date(now.getTime() + 15 * 60 * 1000);
  const tenants = await prisma.tenant.findMany({
    where: { status: "ACTIVE" },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  const outcomes: RefreshOutcome[] = [];
  for (const tenant of tenants) {
    await withTenant({ tenantId: tenant.id, writable: true }, async () => {
      const rows = await prisma.tenantIntegration.findMany({
        where: {
          authType: "oauth",
          status: { in: ["connected", "disconnected"] },
        },
        select: {
          id: true,
          provider: true,
          encryptedCredentials: true,
          metadata: true,
        },
      });
      for (const row of rows) {
        const expiresAt = integrationMetadata(row.metadata).tokenExpiresAt;
        if (typeof expiresAt !== "string") continue;
        const expiry = new Date(expiresAt);
        if (Number.isNaN(expiry.getTime()) || expiry > deadline) continue;
        outcomes.push(await refreshOne(row, fetcher, now));
      }
    });
  }
  return {
    checkedAt: now.toISOString(),
    refreshed: outcomes.filter((outcome) => outcome.status === "refreshed").length,
    permanentErrors: outcomes.filter((outcome) => outcome.status === "permanent_error").length,
    transientErrors: outcomes.filter((outcome) => outcome.status === "transient_error").length,
    skipped: outcomes.filter((outcome) => outcome.status === "skipped").length,
    outcomes,
  };
}
