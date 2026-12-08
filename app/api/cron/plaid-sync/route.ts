/**
 * Pulls Plaid bank feeds (lib/plaid.ts) for every workspace with a connected
 * bank, every six hours. Read-only: transactions, balances as reported by
 * /transactions/sync, and suggested deposit matches. Same guards as the other
 * sweeps: lib/cron-auth.ts for the caller and lib/workflow-lock.ts so a slow
 * run cannot stack.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { plaidConfigured, syncTenantPlaidItems } from "@/lib/plaid";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logError } from "@/lib/logger";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

const LOCK_TTL_MS = 5 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;
  if (!plaidConfigured()) return NextResponse.json({ skipped: "plaid_not_configured" });

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.plaidSync, LOCK_TTL_MS))) {
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    const tenants = await prisma.tenant.findMany({
      where: {
        // FREE is left out on purpose: the Free plan includes no integrations.
        status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] },
        plaidItems: { some: {} },
      },
      select: { id: true },
    });
    const results = [];
    for (const tenant of tenants) {
      results.push(
        await withTenant({ tenantId: tenant.id, writable: true }, async () => {
          try {
            return { tenantId: tenant.id, items: await syncTenantPlaidItems(tenant.id) };
          } catch (error) {
            logError({ route: "cron plaid-sync", tenantId: tenant.id }, error);
            return { tenantId: tenant.id, error: "sync_failed" };
          }
        }),
      );
    }
    return NextResponse.json({ tenants: results.length, results });
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.plaidSync);
  }
}

export const maxDuration = 300;
