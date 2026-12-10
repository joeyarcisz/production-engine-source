import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import QBSyncDashboard from "@/components/admin/QBSyncDashboard";
import { IntegrationsSkeleton } from "@/components/admin/StreamingSkeletons";
import { IntegrationsManager } from "@/components/system/IntegrationsManager";
import QuickBooksConnectionDetail from "@/components/system/QuickBooksConnectionDetail";
import { WebhooksCard } from "@/components/system/WebhooksCard";
import { PlaidBankCard } from "@/components/system/PlaidBankCard";
import { GoogleSheetsCard } from "@/components/system/GoogleSheetsCard";
import SaturationImport from "@/components/system/SaturationImport";
import ApiTokensCard from "@/components/system/ApiTokensCard";
import ConnectClaudeCard from "@/components/system/ConnectClaudeCard";
import { connectorAddress } from "@/lib/oauth/server";
import { apiV1Enabled } from "@/lib/api-v1/flag";
import { offeredScopes } from "@/lib/api-v1/registry";
import { V1_SCOPE_DESCRIPTIONS } from "@/lib/api-v1/scopes";
import { prisma } from "@/lib/prisma";
import { resolvePageTenantContext } from "@/lib/page-tenant";
import { quickBooksConfigured, refreshAccessToken } from "@/lib/quickbooks";
import { planPausedMessage, tenantPlanAllows } from "@/lib/billing/plan-features";
import { requireSystemPageAdmin } from "@/lib/system-page";
import { withTenant, type TenantContext } from "@/lib/tenant-context";

export const metadata = { title: "Integrations · Production Engine" };

/**
 * The QuickBooks connection, in the one place that can connect it.
 *
 * This block used to render on /app/settings behind isPlatformOwner, an env
 * allowlist of AuthUser ids no customer is on, over the same single
 * QuickBooksConnection row (@@unique([tenantId])) this page writes. It was not
 * a platform-operator view: it reads the viewer's OWN workspace through
 * resolvePageTenantContext, so it showed a platform owner exactly what a
 * workspace admin would see on their own Integrations page, and every route it
 * called is requireAdminUser({ adminOnly: true }) already. The cross-tenant
 * surface is /platform. This was a second copy, not a second tier, and the
 * copies drifted: the OAuth callback lands here on success and on failure, so
 * the ?qb= flash the settings card read was unreachable from the page it was
 * on, and #423 sent producers to the panel they could not see.
 *
 * Streams because the token refresh below is a live HTTP call to Intuit with
 * no bounded latency, which has no business holding up first paint of the
 * connection list. An in-page <Suspense>, never a route-level loading.tsx:
 * the page shell and the HTTP status are already out above this boundary
 * (tests/platform/authenticated-status-honesty.test.ts).
 */
/**
 * The callback lands here on failure with ?integration=quickbooks&reason=...
 * Map the reason to fixed copy; never echo a query value onto the page.
 */
function quickBooksCallbackError(
  params: Record<string, string | string[] | undefined>,
): string | null {
  if (params.integration !== "quickbooks" || params.result !== "failed")
    return null;
  const reason = typeof params.reason === "string" ? params.reason : "";
  if (reason === "invalid_state" || reason === "expired_state")
    return "The QuickBooks connection could not be verified. Try again.";
  if (reason === "forbidden_user")
    return "Only a workspace owner or admin can connect QuickBooks.";
  if (reason === "session_mismatch")
    return "Finish connecting QuickBooks in the same browser and workspace where you started it. Try again.";
  return "QuickBooks did not finish connecting. Try again.";
}

async function QuickBooksSection({
  ctx,
  callbackError,
}: {
  ctx: TenantContext;
  callbackError: string | null;
}) {
  // QuickBooksConnection is tenant-scoped, and the refresh writes the same
  // row, so both need the scope re-entered here: this renders in a later React
  // pass than the page, after the page's scope has unwound (Node 22
  // AsyncLocalStorage; scripts/check-tenancy.mjs H4).
  const connection = await withTenant(ctx, async () => {
    const existing = await prisma.quickBooksConnection.findFirst();
    if (
      existing?.connected &&
      existing.refreshTokenEncrypted &&
      existing.accessTokenExpiresAt &&
      existing.accessTokenExpiresAt < new Date() &&
      existing.refreshTokenExpiresAt &&
      existing.refreshTokenExpiresAt > new Date() &&
      (await refreshAccessToken(existing))
    ) {
      return prisma.quickBooksConnection.findFirst();
    }
    return existing;
  });

  const serialized = connection
    ? {
        connected: connection.connected,
        disconnectReason: connection.disconnectReason,
        companyName: connection.companyName,
        realmId: connection.realmId,
        accessTokenExpiresAt:
          connection.accessTokenExpiresAt?.toISOString() ?? null,
        refreshTokenExpiresAt:
          connection.refreshTokenExpiresAt?.toISOString() ?? null,
        // The platform's own QUICKBOOKS_CLIENT_ID is deliberately not sent
        // down. It is a public OAuth value, so nothing leaked when it was, but
        // it is not the workspace's, and the card that received it then asked
        // for the matching secret, which only the platform holds.
      }
    : null;

  const isConnected = connection?.connected === true;
  let syncStats: {
    recentErrors: number;
  } | null = null;
  let recentLogs: Array<{
    id: string;
    entityType: string;
    entityId: string;
    action: string;
    syncType: string;
    success: boolean;
    qbId: string | null;
    error: string | null;
    createdAt: string;
  }> | null = null;

  if (isConnected) {
    const oneDayAgo = new Date(new Date().getTime() - 24 * 60 * 60 * 1000);
    // QBSyncLog is tenant-scoped.
    const [recentErrors, logs] = await withTenant(ctx, () =>
      Promise.all([
        prisma.qBSyncLog.count({
          where: { success: false, createdAt: { gte: oneDayAgo } },
        }),
        prisma.qBSyncLog.findMany({
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
      ]),
    );
    syncStats = {
      recentErrors,
    };
    recentLogs = logs.map((log) => ({
      id: log.id,
      entityType: log.entityType,
      entityId: log.entityId,
      action: log.action,
      syncType: log.syncType,
      success: log.success,
      qbId: log.qbId,
      error: log.error,
      createdAt: log.createdAt.toISOString(),
    }));
  }

  // A saved connection on a plan without QuickBooks would otherwise read as
  // connected while nothing is sent (lib/billing/plan-features.ts).
  const planPaused = !(await tenantPlanAllows("quickbooks", ctx.tenantId));

  return (
    <>
      {planPaused ? (
        <p role="status" className="text-sm text-amber-700">{planPausedMessage("quickbooks")}</p>
      ) : null}
      {/* The row above hides its Connect button when this is false. Without
          the same fact here, the card would keep walking a customer through a
          sign-in the row has just told them they cannot start. */}
      <QuickBooksConnectionDetail
        connection={serialized}
        available={quickBooksConfigured()}
        callbackError={callbackError}
      />

      {isConnected && syncStats && recentLogs ? (
        <QBSyncDashboard stats={syncStats} recentLogs={recentLogs} />
      ) : null}
    </>
  );
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The admin gate first, so a member never reaches a scoped read, then the
  // context the streamed section re-enters below. Both run above the Suspense
  // boundary while the HTTP status can still change.
  await requireSystemPageAdmin();
  const ctx = await resolvePageTenantContext();
  if (!ctx) redirect("/sign-in");
  const callbackError = quickBooksCallbackError(await searchParams);
  const connectorNotice = (await tenantPlanAllows("connector", ctx.tenantId)) ? null : planPausedMessage("connector");

  return (
    <AdminPaperPage width="wide">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h1 className="text-xl font-semibold">Integrations</h1>
        <p className="text-xs text-muted">
          Sign in once and Production Engine pulls in what you need. Nothing
          connects until you sign in; imported records stay if you disconnect.
        </p>
      </div>
      <div className="mt-3">
        <IntegrationsManager
          detail={
            <Suspense fallback={<IntegrationsSkeleton />}>
              <QuickBooksSection ctx={ctx} callbackError={callbackError} />
            </Suspense>
          }
        />
      </div>
      <div id="connect-claude" className="mt-3 scroll-mt-24">
        {connectorNotice ? <p role="status" className="mb-2 text-sm text-amber-700">{connectorNotice}</p> : null}
        <ConnectClaudeCard address={connectorAddress()} />
      </div>
      <div id="connect-webhooks" className="mt-3 scroll-mt-24">
        <WebhooksCard />
      </div>
      <div id="connect-bank-feed" className="mt-3 scroll-mt-24">
        <PlaidBankCard />
      </div>
      <GoogleSheetsCard />
      <SaturationImport />
      {connectorNotice ? <p role="status" className="mt-3 text-sm text-amber-700">{connectorNotice}</p> : null}
      <ApiTokensCard
        restScopes={
          apiV1Enabled() ? offeredScopes().map((scope) => ({ scope, description: V1_SCOPE_DESCRIPTIONS[scope] })) : null
        }
      />
    </AdminPaperPage>
  );
}
