/**
 * Scheduled QuickBooks read sync across every active tenant.
 *
 * Same two central guards as the refresh route: lib/cron-auth.ts for the
 * caller, lib/workflow-lock.ts for concurrency. This is the longer of the two
 * jobs (it walks each tenant's ledger), so it is the one most likely to still
 * be running when the next tick fires.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { runReadSync } from "@/lib/quickbooks-read-sync";
import { verifyCronSecret } from "@/lib/cron-auth";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

/** Under the schedule interval, over a healthy sweep. See lib/workflow-lock. */
const LOCK_TTL_MS = 15 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.quickbooksReadSync, LOCK_TTL_MS))) {
    // 200 on purpose: see the refresh route.
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    const tenants = await prisma.tenant.findMany({
      where: { status: "ACTIVE" },
      select: { id: true },
    });
    const results = [];
    for (const tenant of tenants) {
      results.push(
        await withTenant({ tenantId: tenant.id, writable: true }, async () => {
          try {
            return { tenantId: tenant.id, ...(await runReadSync()) };
          } catch {
            return { tenantId: tenant.id, ok: false as const, reason: "sync_failed" };
          }
        }),
      );
    }
    return NextResponse.json({ tenants: results.length, results });
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.quickbooksReadSync);
  }
}

export const maxDuration = 300;
