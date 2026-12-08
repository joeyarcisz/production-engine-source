/**
 * Keeps every Saturation import current without anyone clicking Update from
 * Saturation: once a day, each workspace signed in to Saturation has its
 * imported projects' actuals refreshed and new Saturation lines added
 * (lib/saturation/import.ts updateAllSaturationProjects). Estimates edited
 * here are never touched. Same guards as the other sweeps: lib/cron-auth.ts
 * for the caller and lib/workflow-lock.ts so a slow run cannot stack.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logError } from "@/lib/logger";
import { SATURATION_SLUG, updateAllSaturationProjects } from "@/lib/saturation/import";
import { SaturationError } from "@/lib/saturation/client";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

const LOCK_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.saturationSync, LOCK_TTL_MS))) {
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    const tenants = await prisma.tenant.findMany({
      where: {
        // FREE is left out on purpose: the Free plan includes no integrations.
        status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] },
        integrations: { some: { slug: SATURATION_SLUG } },
      },
      select: { id: true },
    });
    const results = [];
    for (const tenant of tenants) {
      results.push(
        await withTenant({ tenantId: tenant.id, writable: true }, async () => {
          try {
            return { tenantId: tenant.id, ...(await updateAllSaturationProjects()) };
          } catch (error) {
            // A lapsed sign-in is the workspace's to fix by signing in again.
            if (!(error instanceof SaturationError)) {
              logError({ route: "cron saturation-sync", tenantId: tenant.id }, error);
            }
            return { tenantId: tenant.id, error: "sync_failed" };
          }
        }),
      );
    }
    return NextResponse.json({ tenants: results.length, results });
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.saturationSync);
  }
}

export const maxDuration = 300;
