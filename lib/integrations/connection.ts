import type { Prisma, TenantIntegration } from "@prisma/client";
import {
  decryptCredentials,
  encryptCredentials,
  type McpCredentials,
} from "@/lib/mcp-credentials";
import { prisma } from "@/lib/prisma";
import {
  getOAuthIntegrationProvider,
  loadOAuthClientCredentials,
  type OAuthIntegrationId,
  type OAuthIntegrationProvider,
} from "@/lib/integrations/catalog";
import {
  GOOGLE_PROVIDER_IDS,
  isGoogleProviderId,
} from "@/lib/integrations/google-signin";
import { buildTokenRefreshRequest } from "@/lib/integrations/oauth";
import { probeFrameioAccount } from "@/lib/integrations/frameio";

export interface IntegrationSyncSummary {
  fetched?: number;
  created?: number;
  updated?: number;
  filled?: number;
  unchanged?: number;
  skipped?: number;
  failed?: number;
  deleted?: number;
}

export interface IntegrationMetadata {
  oauthProvider?: string;
  accountLabel?: string | null;
  grantedScopes?: string[];
  tokenExpiresAt?: string | null;
  lastActivityAt?: string | null;
  syncSummary?: IntegrationSyncSummary | null;
  capabilities?: string[];
  [key: string]: unknown;
}

interface OAuthTokenPayload {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

export function integrationMetadata(value: unknown): IntegrationMetadata {
  return value && typeof value === "object" && !Array.isArray(value)
    ? ({ ...(value as Record<string, unknown>) } as IntegrationMetadata)
    : {};
}

function jsonMetadata(value: IntegrationMetadata): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function findIntegrationConnection(
  providerId: OAuthIntegrationId,
): Promise<TenantIntegration | null> {
  const canonical = await prisma.tenantIntegration.findFirst({
    where: { slug: providerId },
  });
  if (canonical) return canonical;
  return prisma.tenantIntegration.findFirst({ where: { provider: providerId } });
}

export async function hasConnectedIntegration(
  providerId: OAuthIntegrationId,
): Promise<boolean> {
  return Boolean(
    await prisma.tenantIntegration.findFirst({
      where: {
        OR: [{ provider: providerId }, { slug: providerId }],
        enabled: true,
        status: "connected",
      },
      select: { id: true },
    }),
  );
}

function existingCredentials(
  row: TenantIntegration | null,
): McpCredentials {
  if (!row?.encryptedCredentials) return {};
  try {
    return decryptCredentials(row.encryptedCredentials);
  } catch {
    return {};
  }
}

export async function upsertOAuthIntegration({
  tenantId,
  provider,
  accessToken,
  refreshToken,
  grantedScopes,
  tokenExpiresAt,
  accountLabel,
  extraMetadata,
}: {
  tenantId: string;
  provider: OAuthIntegrationProvider;
  accessToken: string;
  refreshToken?: string;
  grantedScopes: string[];
  tokenExpiresAt: Date | null;
  accountLabel?: string | null;
  /** Provider facts read at connect time, such as Frame.io account ids. */
  extraMetadata?: Record<string, unknown>;
}): Promise<TenantIntegration> {
  const existing = await findIntegrationConnection(provider.id);
  const priorCredentials = existingCredentials(existing);
  const credentials: McpCredentials = {
    accessToken,
    ...(refreshToken || priorCredentials.refreshToken
      ? { refreshToken: refreshToken ?? priorCredentials.refreshToken }
      : {}),
    ...(grantedScopes.length > 0 ? { oauthScopes: grantedScopes } : {}),
  };
  const previousMetadata = integrationMetadata(existing?.metadata);
  const now = new Date();
  const metadata: IntegrationMetadata = {
    ...previousMetadata,
    ...(extraMetadata ?? {}),
    oauthProvider: provider.id,
    accountLabel: accountLabel ?? previousMetadata.accountLabel ?? null,
    grantedScopes,
    tokenExpiresAt: tokenExpiresAt?.toISOString() ?? null,
    lastActivityAt: now.toISOString(),
    capabilities: [...provider.capabilities],
    notGrantedReason: null,
  };
  const data = {
    name: provider.name,
    slug: provider.id,
    provider: provider.id,
    transport: "http",
    serverUrl: provider.apiBaseUrl,
    authType: "oauth",
    encryptedCredentials: encryptCredentials(credentials),
    status: "connected",
    enabled: true,
    lastTestedAt: now,
    lastError: null,
    metadata: jsonMetadata(metadata),
  };
  if (existing) {
    return prisma.tenantIntegration.update({
      where: { id: existing.id },
      data,
    });
  }
  return prisma.tenantIntegration.create({
    data: {
      tenantId,
      ...data,
    },
  });
}

async function refreshAccessToken(
  row: TenantIntegration,
  provider: OAuthIntegrationProvider,
  credentials: McpCredentials,
): Promise<string> {
  if (!credentials.refreshToken) {
    throw new Error(`${provider.name} needs to be reconnected`);
  }
  const client = loadOAuthClientCredentials(provider);
  const request = buildTokenRefreshRequest({
    provider,
    clientId: client.clientId,
    clientSecret: client.clientSecret,
    refreshToken: credentials.refreshToken,
  });
  const response = await fetch(request.url, {
    method: "POST",
    headers: request.headers,
    body: request.body.toString(),
  });
  const body = (await response.json().catch(() => ({}))) as OAuthTokenPayload;
  if (!response.ok || !body.access_token) {
    await prisma.tenantIntegration.update({
      where: { id: row.id },
      data: {
        status: "error",
        lastError: `${provider.name} needs to be reconnected`,
      },
    });
    throw new Error(`${provider.name} needs to be reconnected`);
  }
  const metadata = integrationMetadata(row.metadata);
  const expiresAt = body.expires_in
    ? new Date(Date.now() + body.expires_in * 1000)
    : null;
  const nextCredentials: McpCredentials = {
    ...credentials,
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? credentials.refreshToken,
  };
  await prisma.tenantIntegration.update({
    where: { id: row.id },
    data: {
      encryptedCredentials: encryptCredentials(nextCredentials),
      status: "connected",
      enabled: true,
      lastTestedAt: new Date(),
      lastError: null,
      metadata: jsonMetadata({
        ...metadata,
        tokenExpiresAt: expiresAt?.toISOString() ?? null,
        lastActivityAt: new Date().toISOString(),
      }),
    },
  });
  return body.access_token;
}

export async function requireIntegrationAccessToken(
  providerId: OAuthIntegrationId,
): Promise<string> {
  const provider = getOAuthIntegrationProvider(providerId);
  const row = await findIntegrationConnection(providerId);
  if (
    !provider ||
    !row?.enabled ||
    row.status !== "connected" ||
    !row.encryptedCredentials
  ) {
    throw new Error(`${provider?.name ?? "This service"} is not connected`);
  }
  const credentials = decryptCredentials(row.encryptedCredentials);
  if (!credentials.accessToken) {
    throw new Error(`${provider.name} needs to be reconnected`);
  }
  const metadata = integrationMetadata(row.metadata);
  const expiresAt =
    typeof metadata.tokenExpiresAt === "string"
      ? new Date(metadata.tokenExpiresAt)
      : null;
  if (
    !expiresAt ||
    Number.isNaN(expiresAt.getTime()) ||
    expiresAt.getTime() > Date.now() + 60_000
  ) {
    return credentials.accessToken;
  }
  return refreshAccessToken(row, provider, credentials);
}

export async function updateIntegrationActivity({
  providerId,
  syncSummary,
  error,
}: {
  providerId: OAuthIntegrationId;
  syncSummary?: IntegrationSyncSummary;
  error?: string | null;
}): Promise<void> {
  const row = await findIntegrationConnection(providerId);
  if (!row) return;
  const metadata = integrationMetadata(row.metadata);
  await prisma.tenantIntegration.update({
    where: { id: row.id },
    data: {
      status: error ? "error" : "connected",
      enabled: true,
      lastTestedAt: new Date(),
      lastError: error ?? null,
      metadata: jsonMetadata({
        ...metadata,
        lastActivityAt: new Date().toISOString(),
        ...(syncSummary ? { syncSummary } : {}),
      }),
    },
  });
}

/**
 * Disconnecting any Google row disconnects Google: the three share one
 * sign-in, so leaving two of them holding the same token would keep Google
 * connected behind a row that says it is not.
 */
export async function disconnectIntegration(
  providerId: OAuthIntegrationId,
): Promise<number> {
  const ids: string[] = isGoogleProviderId(providerId)
    ? [...GOOGLE_PROVIDER_IDS]
    : [providerId];
  const result = await prisma.tenantIntegration.deleteMany({
    where: { OR: [{ provider: { in: ids } }, { slug: { in: ids } }] },
  });
  return result.count;
}

/**
 * Record that a Google sign-in did not include this row's scope. The row keeps
 * no credentials, so nothing can call Google for it, and the page reads the
 * reason back as a plain sentence.
 */
export async function markIntegrationNotGranted({
  tenantId,
  provider,
  reason,
  accountLabel,
}: {
  tenantId: string;
  provider: OAuthIntegrationProvider;
  reason: string;
  accountLabel?: string | null;
}): Promise<TenantIntegration> {
  const existing = await findIntegrationConnection(provider.id);
  const previousMetadata = integrationMetadata(existing?.metadata);
  const metadata: IntegrationMetadata = {
    ...previousMetadata,
    oauthProvider: provider.id,
    accountLabel: accountLabel ?? null,
    grantedScopes: [],
    tokenExpiresAt: null,
    notGrantedReason: reason,
  };
  const data = {
    name: provider.name,
    slug: provider.id,
    provider: provider.id,
    transport: "http",
    serverUrl: provider.apiBaseUrl,
    authType: "oauth",
    encryptedCredentials: null,
    status: "not_granted",
    enabled: false,
    lastTestedAt: new Date(),
    lastError: null,
    metadata: jsonMetadata(metadata),
  };
  if (existing) {
    return prisma.tenantIntegration.update({
      where: { id: existing.id },
      data,
    });
  }
  return prisma.tenantIntegration.create({ data: { tenantId, ...data } });
}

async function readOptionalJson(
  url: string,
  accessToken: string,
): Promise<Record<string, unknown> | null> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  const body = await response.json().catch(() => null);
  return body && typeof body === "object"
    ? (body as Record<string, unknown>)
    : null;
}

/** The signed-in Google account's email, from the openid email scope. */
async function fetchGoogleIdentityLabel(
  accessToken: string,
): Promise<string | null> {
  const body = await readOptionalJson(
    "https://openidconnect.googleapis.com/v1/userinfo",
    accessToken,
  );
  return typeof body?.email === "string" ? body.email : null;
}

export async function fetchIntegrationAccountLabel(
  providerId: string,
  accessToken: string,
): Promise<string | null> {
  if (providerId === "google" || isGoogleProviderId(providerId)) {
    const identity = await fetchGoogleIdentityLabel(accessToken);
    if (identity || providerId === "google") return identity;
  }
  if (providerId === "google_drive") {
    const body = await readOptionalJson(
      "https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)",
      accessToken,
    );
    const user = body?.user as Record<string, unknown> | undefined;
    return typeof user?.emailAddress === "string"
      ? user.emailAddress
      : typeof user?.displayName === "string"
        ? user.displayName
        : null;
  }
  if (providerId === "google_people") {
    const body = await readOptionalJson(
      "https://people.googleapis.com/v1/people/me?personFields=names,emailAddresses",
      accessToken,
    );
    const emails = Array.isArray(body?.emailAddresses)
      ? (body.emailAddresses as Array<Record<string, unknown>>)
      : [];
    const names = Array.isArray(body?.names)
      ? (body.names as Array<Record<string, unknown>>)
      : [];
    return typeof emails[0]?.value === "string"
      ? (emails[0].value as string)
      : typeof names[0]?.displayName === "string"
        ? (names[0].displayName as string)
        : null;
  }
  if (providerId === "google_calendar") {
    const body = await readOptionalJson(
      "https://www.googleapis.com/calendar/v3/users/me/calendarList/primary?fields=summary",
      accessToken,
    );
    return typeof body?.summary === "string" ? body.summary : null;
  }
  if (providerId === "frameio") {
    const probe = await probeFrameioAccount(accessToken);
    return probe.ok ? probe.accountLabel : null;
  }
  const body = await readOptionalJson(
    "https://api.vimeo.com/me?fields=name,link",
    accessToken,
  );
  return typeof body?.name === "string" ? body.name : null;
}
