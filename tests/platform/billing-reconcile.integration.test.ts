/**
 * The billing-reconcile sweep against a real Postgres.
 *
 * lib/billing/reconcile-sweep.ts reads every Stripe-backed workspace and
 * syncs it with Stripe, healing anything a webhook missed. This proves the
 * sweep wires that sync to the database correctly, returns the right tallies,
 * and refuses an unauthenticated caller.
 *
 * NO EMAIL LEAVES THE PROCESS. STRIPE_SECRET_KEY is deliberately unset, so
 * getStripeClient throws BillingConfigurationError and the cron skips billing
 * reconciliation gracefully.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

const CRON_SECRET = "test-cron-secret-value";

function cronRequest(secret: string | null = CRON_SECRET): Request {
  return new Request("https://production-engine.test/api/cron/billing-reconcile", {
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });
}

test("billing reconcile sweep", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.CRON_SECRET = CRON_SECRET;
  delete process.env.STRIPE_SECRET_KEY;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { resetStripeClientForTests } = await import("../../lib/billing/stripe");
    const { PE_BASELINE_TENANT_ID } = await import("../../lib/pe-baseline");
    const { runBillingReconcileSweep } = await import("../../lib/billing/reconcile-sweep");
    const { GET } = await import("../../app/api/cron/billing-reconcile/route");

    /** A workspace with Stripe backing. */
    async function seedWorkspace(args: {
      id?: string;
      slug: string;
      status: "ACTIVE" | "SUSPENDED" | "CANCELED";
      stripeCustomerId: string | null;
      stripeSubscriptionId: string | null;
    }) {
      const tenant = await prisma.tenant.create({
        data: {
          ...(args.id ? { id: args.id } : {}),
          slug: args.slug,
          name: `${args.slug} films`,
          status: args.status,
          stripeCustomerId: args.stripeCustomerId,
          stripeSubscriptionId: args.stripeSubscriptionId,
        },
      });
      return tenant;
    }

    const statusOf = async (id: string) =>
      (await prisma.tenant.findUnique({ where: { id } }))?.status;

    // ── seed ────────────────────────────────────────────────────────────
    const suspended = await seedWorkspace({
      slug: "suspended",
      status: "SUSPENDED",
      stripeCustomerId: "cust_a",
      stripeSubscriptionId: "sub_old_a",
    });
    const active = await seedWorkspace({
      slug: "active",
      status: "ACTIVE",
      stripeCustomerId: "cust_b",
      stripeSubscriptionId: "sub_b",
    });
    const noCustomerId = await seedWorkspace({
      slug: "nocustomer",
      status: "ACTIVE",
      stripeCustomerId: null,
      stripeSubscriptionId: null,
    });
    await seedWorkspace({
      id: PE_BASELINE_TENANT_ID,
      slug: "pe_baseline",
      status: "ACTIVE",
      stripeCustomerId: "cust_baseline",
      stripeSubscriptionId: "sub_baseline",
    });

    // Fake Stripe: returns different sub states for different customers.
    const fakeStripe = {
      subscriptions: {
        list: async ({ customer }: { customer: string }) => {
          const byCustomer: Record<
            string,
            {
              id: string;
              status: string;
              created: number;
              current_period_end?: number;
              items: { data: unknown[] };
            }[]
          > = {
            cust_a: [
              {
                id: "sub_a",
                status: "active",
                created: 10,
                items: { data: [] },
              },
            ],
            cust_b: [
              {
                id: "sub_b",
                status: "active",
                created: 20,
                items: { data: [] },
              },
            ],
            cust_error: [],
          };

          // cust_error throws on list.
          if (customer === "cust_error") {
            throw new Error("Stripe API error");
          }

          return { data: byCustomer[customer] ?? [] };
        },
      },
    };

    await t.test("tenant SUSPENDED with active Stripe sub becomes ACTIVE", async () => {
      resetStripeClientForTests();
      const result = await runBillingReconcileSweep(fakeStripe);

      // Only suspended and active are candidates (have stripeCustomerId and are not baseline).
      assert.equal(result.candidates, 2, JSON.stringify(result));
      assert.equal(result.synced, 2, JSON.stringify(result));
      assert.equal(result.changed, 1, `Expected 1 changed: ${JSON.stringify(result)}`);
      assert.equal(result.unchanged, 1, JSON.stringify(result));
      assert.equal(result.failed, 0, JSON.stringify(result));

      assert.equal(await statusOf(suspended.id), "ACTIVE");
      assert.equal(await statusOf(active.id), "ACTIVE");
    });

    await t.test("tenant with no stripeCustomerId is not a candidate", async () => {
      resetStripeClientForTests();
      assert.equal(await statusOf(noCustomerId.id), "ACTIVE");
    });

    await t.test(
      "tenant with matching status and sub id counts unchanged",
      async () => {
        resetStripeClientForTests();
        const result = await runBillingReconcileSweep(fakeStripe);

        // active already matches Stripe, so it counts unchanged.
        const unchanged = result.unchanged;
        assert(unchanged > 0, `Expected unchanged count > 0: ${JSON.stringify(result)}`);
      },
    );

    await t.test("Stripe read error increments failed and loop continues", async () => {
      resetStripeClientForTests();
      // Add a tenant with cust_error that will throw on Stripe list.
      const errorTenant = await seedWorkspace({
        slug: "error-tenant",
        status: "ACTIVE",
        stripeCustomerId: "cust_error",
        stripeSubscriptionId: "sub_error",
      });

      const result = await runBillingReconcileSweep(fakeStripe);

      assert.equal(result.failed, 1, JSON.stringify(result));
      // Other tenants were still processed.
      assert(result.synced > 0, JSON.stringify(result));
      assert.equal(await statusOf(errorTenant.id), "ACTIVE");
    });

    // ── the route's guard ───────────────────────────────────────────────
    await t.test("an unauthenticated caller is refused", async () => {
      resetStripeClientForTests();
      assert.equal((await GET(cronRequest(null))).status, 401);
      assert.equal((await GET(cronRequest("wrong-secret"))).status, 401);
    });

    await t.test(
      "billing not configured returns 200 with skipped message",
      async () => {
        resetStripeClientForTests();
        delete process.env.STRIPE_SECRET_KEY;

        const response = await GET(cronRequest());
        assert.equal(response.status, 200);
        const json = await response.json();
        assert.equal(json.skipped, "billing_not_configured");
      },
    );
  } finally {
    await db.stop();
  }
});
