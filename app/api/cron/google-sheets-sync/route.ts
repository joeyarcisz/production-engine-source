/**
 * Keeps every workspace's live Google Sheets workbook current, every 15
 * minutes (lib/google-sheets-workbook.ts). Only tabs whose data changed are
 * rewritten, so a quiet workspace costs one Sheets metadata read. Same guards
 * as the other sweeps: lib/cron-auth.ts for the caller and lib/workflow-lock.ts
 * so a slow run cannot stack.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logError } from "@/lib/logger";
import { GoogleSheetsError } from "@/lib/google-sheets";
import { googleSheetsConfigured, syncWorkbook } from "@/lib/google-sheets-workbook";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

const LOCK_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;
  if (!googleSheetsConfigured()) return NextResponse.json({ skipped: "google_not_configured" });

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.googleSheetsSync, LOCK_TTL_MS))) {
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    const tenants = await prisma.tenant.findMany({
      where: {
        // FREE is left out on purpose: the Free plan includes no integrations.
        status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] },
        googleSheetsWorkbook: { isNot: null },
      },
      select: { id: true },
    });
    const results = [];
    for (const tenant of tenants) {
      results.push(
        await withTenant({ tenantId: tenant.id, writable: true }, async () => {
          try {
            const result = await syncWorkbook();
            return { tenantId: tenant.id, written: result.written.length };
          } catch (error) {
            // The workbook row already records the admin-facing message.
            if (!(error instanceof GoogleSheetsError)) {
              logError({ route: "cron google-sheets-sync", tenantId: tenant.id }, error);
            }
            return { tenantId: tenant.id, error: "sync_failed" };
          }
        }),
      );
    }
    return NextResponse.json({ tenants: results.length, results });
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.googleSheetsSync);
  }
}

export const maxDuration = 300;
