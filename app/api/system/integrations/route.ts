import { NextResponse } from "next/server";
import {
  CUSTOMER_INTEGRATION_PROVIDERS,
  getOAuthIntegrationProvider,
  hasOAuthClientCredentials,
  type CustomerIntegrationId,
} from "@/lib/integrations/catalog";
import { integrationMetadata } from "@/lib/integrations/connection";
import {
  GOOGLE_DRIVE_FILE_SCOPE,
  isGoogleProviderId,
  normalizePickedDriveItems,
} from "@/lib/integrations/google-signin";
import { prisma } from "@/lib/prisma";
import { quickBooksConfigured } from "@/lib/quickbooks";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

export type CustomerIntegrationState =
  | "not_connected"
  | "connected"
  | "needs_attention";

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;

  const providerIds = CUSTOMER_INTEGRATION_PROVIDERS.map(
    (provider) => provider.id,
  ).filter((id): id is Exclude<CustomerIntegrationId, "quickbooks"> =>
    id !== "quickbooks",
  );
  const [connections, quickBooks] = await Promise.all([
    prisma.tenantIntegration.findMany({
      where: {
        OR: [
          { provider: { in: providerIds } },
          { slug: { in: providerIds } },
        ],
      },
      select: {
        provider: true,
        slug: true,
        status: true,
        enabled: true,
        lastTestedAt: true,
        lastError: true,
        metadata: true,
      },
    }),
    prisma.quickBooksConnection.findFirst({
      where: { tenantId: auth.tenantId },
      select: {
        connected: true,
        companyName: true,
        updatedAt: true,
      },
    }),
  ]);

  return NextResponse.json(
    CUSTOMER_INTEGRATION_PROVIDERS.map((provider) => {
      if (provider.id === "quickbooks") {
        return {
          ...provider,
          state: quickBooks?.connected ? "connected" : "not_connected",
          connected: quickBooks?.connected ?? false,
          available: quickBooksConfigured(),
          accountLabel: quickBooks?.companyName ?? null,
          lastActivityAt: quickBooks?.connected
            ? quickBooks.updatedAt.toISOString()
            : null,
          lastError: null,
          syncSummary: null,
        };
      }
      const oauthProvider = getOAuthIntegrationProvider(provider.id);
      const providerConnections = connections.filter(
        (connection) =>
          connection.provider === provider.id ||
          connection.slug === provider.id,
      );
      const row =
        providerConnections.find(
          (connection) =>
            connection.enabled && connection.status === "connected",
        ) ??
        providerConnections.find(
          (connection) => connection.slug === provider.id,
        ) ??
        providerConnections[0];
      const metadata = integrationMetadata(row?.metadata);
      const connected = Boolean(
        row?.enabled && row.status === "connected",
      );
      const state: CustomerIntegrationState = connected
        ? "connected"
        : row?.status === "error"
          ? "needs_attention"
          : "not_connected";
      return {
        ...provider,
        state,
        connected,
        // A sign-in the server has no client for cannot be started, now or on
        // any retry. The page needs that fact to stop offering the button.
        available: Boolean(
          oauthProvider && hasOAuthClientCredentials(oauthProvider),
        ),
        accountLabel: metadata.accountLabel ?? null,
        lastActivityAt:
          metadata.lastActivityAt ?? row?.lastTestedAt?.toISOString() ?? null,
        lastError:
          row?.status === "not_granted" &&
          typeof metadata.notGrantedReason === "string"
            ? metadata.notGrantedReason
            : row?.lastError
              ? `${provider.name} needs attention. Reconnect it or try again.`
              : null,
        syncSummary: metadata.syncSummary ?? null,
        // The Google rows share one sign-in and one Connect button.
        group: isGoogleProviderId(provider.id) ? "google" : null,
        ...(provider.id === "google_drive"
          ? {
              pickedItems: normalizePickedDriveItems(metadata.pickedItems),
              // A connection made before the move to drive.file can already
              // see the whole Drive, so there is nothing to pick until it
              // reconnects.
              limitedToPickedFiles: Boolean(
                connected &&
                  Array.isArray(metadata.grantedScopes) &&
                  metadata.grantedScopes.includes(GOOGLE_DRIVE_FILE_SCOPE),
              ),
            }
          : {}),
      };
    }),
  );
}

export const GET = withTenantRoute(GETInner);
