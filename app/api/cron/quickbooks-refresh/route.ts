/**
 * Scheduled QuickBooks token refresh across every active tenant.
 *
 * Two guards, both central rather than inline:
 *  - lib/cron-auth.ts proves the caller is the scheduler, in constant time;
 *  - lib/workflow-lock.ts proves no earlier sweep is still running. Two
 *    concurrent sweeps would refresh the same OAuth token twice, and the
 *    second write would store a token the provider had already rotated away,
 *    breaking that tenant's connection until someone reconnected it by hand.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { getQuickBooksConnection, refreshAccessToken } from "@/lib/quickbooks";
import { verifyCronSecret } from "@/lib/cron-auth";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

/** Under the schedule interval, over a healthy sweep. See lib/workflow-lock. */
const LOCK_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.quickbooksRefresh, LOCK_TTL_MS))) {
    // 200, not an error: an overlapping tick is the lock working, and a
    // scheduler that sees 5xx will retry and make the pile-up worse.
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    const tenants = await prisma.tenant.findMany({
      where: { status: "ACTIVE" },
      select: { id: true },
    });
    let refreshed = 0;
    let failed = 0;
    for (const tenant of tenants) {
      await withTenant({ tenantId: tenant.id, writable: true }, async () => {
        const c = await getQuickBooksConnection();
        if (
          !c?.connected ||
          !c.refreshTokenEncrypted ||
          (c.accessTokenExpiresAt &&
            c.accessTokenExpiresAt > new Date(Date.now() + 30 * 60_000))
        )
          return;
        if (await refreshAccessToken(c)) refreshed++;
        else failed++;
      });
    }
    return NextResponse.json({ tenants: tenants.length, refreshed, failed });
  } finally {
    // Hand the slot back so a fast sweep does not block the next tick. The
    // TTL still covers a crash between claim and release.
    await releaseWorkflowLock(WORKFLOW_LOCKS.quickbooksRefresh);
  }
}

export const maxDuration = 300;
