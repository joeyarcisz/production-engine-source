/**
 * The billing-reconcile sweep: read every Stripe-backed workspace and sync it
 * with Stripe, healing anything a webhook missed.
 *
 * Stripe stops retrying webhooks after about three days, so a missed event (a
 * webhook dropped by a firewall, a transient network failure, or a bug in the
 * handler) leaves a paying workspace locked or a canceled one open
 * forever. This is the job that makes that impossible: every Stripe customer
 * is read and synced back to reality once a day, no matter what the webhook
 * queue said.
 *
 * FAIL TOWARD THE CUSTOMER. syncTenantBilling reads Stripe and writes nothing
 * when the read throws, so an outage can never downgrade a workspace.
 * syncTenantBilling is the same read that the webhook handler uses
 * (lib/billing/subscription-sync.ts), so it carries the same guarantees.
 *
 * PARTIAL FAILURE IS NORMAL AND IS NOT FATAL. One workspace that throws is
 * caught, counted, and logged; the sweep continues.
 */
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import { syncTenantBilling, type StripeBillingReader } from "./subscription-sync";

export interface BillingReconcileSweepResult {
  candidates: number;
  synced: number;
  unchanged: number;
  changed: number;
  failed: number;
}

export async function runBillingReconcileSweep(
  stripe: StripeBillingReader,
): Promise<BillingReconcileSweepResult> {
  let synced = 0;
  let unchanged = 0;
  let changed = 0;
  let failed = 0;

  const candidates = await prisma.tenant.findMany({
    where: { stripeCustomerId: { not: null }, ...EXCLUDING_BASELINE_TENANT },
    select: { id: true, status: true, stripeSubscriptionId: true },
  });

  for (const tenant of candidates) {
    try {
      const outcome = await syncTenantBilling(tenant.id, stripe);

      if (!outcome.synced) {
        // No subscription in Stripe, or the tenant was deleted. Neither case
        // updates the workspace, so neither counts.
        continue;
      }

      synced++;

      const statusChanged = outcome.status !== tenant.status;
      const subscriptionChanged = outcome.subscriptionId !== tenant.stripeSubscriptionId;

      if (statusChanged || subscriptionChanged) {
        changed++;
        logError(
          { route: "cron/billing-reconcile", tenantId: tenant.id },
          new Error(
            `Reconcile corrected billing state: ${tenant.status} to ${outcome.status}`,
          ),
        );
      } else {
        unchanged++;
      }
    } catch (error) {
      failed++;
      logError({ route: "cron/billing-reconcile", tenantId: tenant.id }, error);
    }
  }

  return { candidates: candidates.length, synced, unchanged, changed, failed };
}
