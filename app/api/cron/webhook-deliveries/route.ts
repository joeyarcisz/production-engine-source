/**
 * Sends queued outgoing webhooks and Slack messages (lib/webhooks.ts).
 *
 * Runs every minute so a receiver hears about a change within a minute or
 * two of it committing. Same guards as the other sweeps: lib/cron-auth.ts for
 * the caller, lib/workflow-lock.ts so a slow receiver cannot stack runs, and
 * each row is claimed before it is sent so an overlap still cannot double-send.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { deliverDueWebhooks } from "@/lib/webhooks";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logError } from "@/lib/logger";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

/** Each send is capped at 10 seconds, so a full sweep can run long; stay under maxDuration. */
const LOCK_TTL_MS = 5 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.webhookDeliveries, LOCK_TTL_MS))) {
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    // Only workspaces that have somewhere to send. Suspended and canceled
    // workspaces keep their queue; it drains if they come back.
    const tenants = await prisma.tenant.findMany({
      where: {
        // FREE is left out on purpose: the Free plan includes no integrations.
        status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] },
        webhookEndpoints: { some: { enabled: true } },
      },
      select: { id: true },
    });
    const results = [];
    for (const tenant of tenants) {
      results.push(
        await withTenant({ tenantId: tenant.id, writable: true }, async () => {
          try {
            return { tenantId: tenant.id, ...(await deliverDueWebhooks()) };
          } catch (error) {
            logError({ route: "cron webhook-deliveries", tenantId: tenant.id }, error);
            return { tenantId: tenant.id, error: "delivery_failed" };
          }
        }),
      );
    }
    return NextResponse.json({ tenants: results.length, results });
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.webhookDeliveries);
  }
}

export const maxDuration = 300;
