import { Suspense } from "react";
import type { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import Link from "next/link";
import BurdenSettings from "@/components/admin/BurdenSettings";
import McpIntegrationsCard from "@/components/admin/McpIntegrationsCard";
import BillingSettings from "@/components/admin/BillingSettings";
import DepositCollectionSettings from "@/components/admin/DepositCollectionSettings";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/seo";
import { isFoundingTenant } from "@/lib/billing/founding";
import { resolvePageTenantContext } from "@/lib/page-tenant";
import { withTenant, type TenantContext } from "@/lib/tenant-context";
import AiCreditsCard from "@/components/admin/AiCreditsCard";
import { getCreditSummary } from "@/lib/billing/credit-summary";
import { AiCreditsSkeleton, BillingSettingsSkeleton } from "@/components/admin/StreamingSkeletons";
import { seatCapacity } from "@/lib/billing/capacity";
import { allowsExtraSeats, configuredPlanPriceId, PLAN_CATALOG, SOLD_PLAN_KEYS } from "@/lib/billing/catalog";
import type { PlanChangeControlProps } from "@/components/admin/PlanChangeControl";
import { storageUsageLine, usageAllowance } from "@/lib/billing/usage-caps";
import { getStripeClient } from "@/lib/billing/stripe";
import { syncTenantBilling } from "@/lib/billing/subscription-sync";
import { getPaymentAccountView, refreshPaymentAccount } from "@/lib/billing/connect";

/* Named for the thing a producer came here to do. It was "Settings", which is
   what the route is called, and the sidebar has a "Workspace" row that is also
   settings, so two rows would have carried one word. The tab, the menu row and
   the page heading now all say Plan & Billing, which the title test enforces
   against lib/app-nav.ts. */
export const metadata = { title: "Plan & Billing · Production Engine" };

type ScopedTenant = Prisma.TenantGetPayload<{
  select: {
    planTier: true;
    status: true;
    stripeCustomerId: true;
    stripeSubscriptionId: true;
    currentPeriodEnd: true;
    cancelAt: true;
    trialEndsAt: true;
    subscriptionTrialEnd: true;
    slug: true;
    createdAt: true;
    foundingGrantedAt: true;
    storageKibUsed: true;
    freeReleasedAt: true;
  };
}>;

/**
 * The Billing card's own data. seatCapacity is three sequential round trips
 * and is by far the most expensive thing on this page, so it streams behind an
 * in-page <Suspense> while the page shell, and the HTTP status, is already
 * out. Renders in a later React pass than the page, hence the explicit tenant
 * re-entry (Node 22 AsyncLocalStorage; see TrafficCockpitSummary.tsx).
 */
async function BillingSection({
  ctx,
  tenant,
  canManage,
}: {
  ctx: TenantContext;
  tenant: ScopedTenant;
  canManage: boolean;
}) {
  const [seats, tier] = await withTenant(ctx, () =>
    Promise.all([
      seatCapacity(ctx.tenantId),
      prisma.planTier.findUnique({ where: { key: tenant.planTier } }),
    ]),
  );

  /* A Founding 100 founder who chose a plan during the free period is ACTIVE
     on a subscription that is still trialing, so the trial banner, which
     carries the referral link, no longer renders for them. A referral still
     adds a month before their first charge (lib/billing/founding-referrals.ts),
     so the link sits beside the free-until sentence instead. */
  const inFreePeriod =
    tenant.status === "ACTIVE" &&
    tenant.subscriptionTrialEnd != null &&
    tenant.subscriptionTrialEnd > new Date();
  const referralHref =
    inFreePeriod &&
    (await isFoundingTenant({
      createdAt: tenant.createdAt,
      trialEndsAt: tenant.trialEndsAt,
    }).catch(() => false))
      ? `${SITE_URL}/signup?ref=${encodeURIComponent(tenant.slug)}`
      : null;

  const planChange =
    canManage && tenant.status === "ACTIVE" && tenant.stripeSubscriptionId && seats.extra > 0
      ? await withTenant(ctx, () => planChangeChoices(tenant.planTier))
      : null;

  return (
    <BillingSettings
      planName={tier?.name ?? tenant.planTier}
      status={tenant.status}
      currentPeriodEnd={tenant.currentPeriodEnd?.toISOString().slice(0, 10) ?? null}
      cancelAt={tenant.cancelAt?.toISOString().slice(0, 10) ?? null}
      /* The date a self-serve workspace actually runs out, which nothing in
         the product read.

         `currentPeriodEnd` beside it is the Stripe SUBSCRIPTION period and is
         null until somebody subscribes, so on a trialing workspace the billing
         card printed a plan, the word TRIALING, and no date at all. The one
         number that decides whether the workspace still opens next month sat
         in the column and was never selected. Schema calls it informational
         because the AI ceiling keys off `status`, not this; informational to
         the enforcement layer is not the same as unimportant to the customer
         paying for it. */
      trialEndsAt={tenant.trialEndsAt?.toISOString().slice(0, 10) ?? null}
      /* The page decides whether that trial is still ahead, not the client
         component: BillingSettings must render identically for the same
         inputs, and `new Date()` inside it would make that false. */
      subscriptionTrialEnd={
        tenant.subscriptionTrialEnd && tenant.subscriptionTrialEnd > new Date()
          ? tenant.subscriptionTrialEnd.toISOString().slice(0, 10)
          : null
      }
      referralHref={referralHref}
      /* A workspace granted a founding spot has no free-period clock for a
         referral to extend, so it gets its own line: the rate, and its link. */
      foundingGrantedReferralHref={
        tenant.foundingGrantedAt ? `${SITE_URL}/signup?ref=${encodeURIComponent(tenant.slug)}` : null
      }
      hasStripeCustomer={Boolean(tenant.stripeCustomerId)}
      hasSubscription={Boolean(tenant.stripeSubscriptionId)}
      usedSeats={seats.used}
      includedSeats={seats.included}
      extraSeats={seats.extra}
      seatLimit={seats.limit}
      activeProjectLimit={tier?.activeProjectLimit ?? null}
      /* Read against the same allowance the upload check uses
         (lib/billing/usage-caps.ts), so the card and a refusal cannot disagree. */
      storageUsage={storageUsageLine(usageAllowance(tenant), tenant.storageKibUsed)}
      canManage={canManage}
      /* Released from Free for being idle (lib/billing/free-idle.ts): the card
         says why it is read-only and offers to reopen it. */
      freeReleased={tenant.status === "SUSPENDED" && tenant.freeReleasedAt != null}
      planChange={planChange}
    />
  );
}

/* The Stripe portal refuses any plan change on a subscription with add-on
   seats, so those teams change plan here (lib/billing/plan-change.ts). Only
   the sold plan is offered, and only once its Stripe price is set. */
async function planChangeChoices(
  currentPlan: ScopedTenant["planTier"],
): Promise<Omit<PlanChangeControlProps, "usedSeats"> | null> {
  if (currentPlan === "FREE") return null;
  const rows = await prisma.planTier.findMany({
    where: { key: { in: [...SOLD_PLAN_KEYS] } },
    select: { key: true, name: true, seatLimit: true, stripePriceIdMonthly: true, stripePriceIdYearly: true },
  });
  const options = SOLD_PLAN_KEYS.flatMap((key) => {
    const row = rows.find((candidate) => candidate.key === key);
    const priced =
      row?.stripePriceIdMonthly ||
      row?.stripePriceIdYearly ||
      configuredPlanPriceId(key, "monthly") ||
      configuredPlanPriceId(key, "yearly");
    if (!priced) return [];
    return [
      {
        key,
        name: row?.name ?? PLAN_CATALOG[key].name,
        includedSeats: row?.seatLimit ?? PLAN_CATALOG[key].includedSeats,
        sellsExtraSeats: allowsExtraSeats(key),
      },
    ];
  });
  return options.some((option) => option.key === currentPlan) ? { currentPlan, options } : null;
}

/** The AI credits card's data. Streams behind its own <Suspense>, like BillingSection. */
async function AiCreditsSection({
  ctx,
  canManage,
  checkoutResult,
}: {
  ctx: TenantContext;
  canManage: boolean;
  checkoutResult: "success" | "canceled" | null;
}) {
  const summary = await withTenant(ctx, () => getCreditSummary(ctx.tenantId));
  if (!summary) return null;
  return <AiCreditsCard summary={summary} canManage={canManage} checkoutResult={checkoutResult} />;
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Everything that decides whether this page exists and who may see it is
  // awaited HERE, above the boundary, while the HTTP status can still change:
  // the session, and a real tenant-scoped read of the workspace row. A broken
  // tenant scope or an unreachable database therefore still answers 500
  // instead of streaming a 200 over a page with its sections missing, which
  // is precisely how the original /app/settings tenancy bug survived an audit.
  const ctx = await resolvePageTenantContext();
  if (!ctx) redirect("/sign-in");

  const isTenantAdmin = ctx.role === "ADMIN" || ctx.role === "OWNER";

  /* Back from Stripe Checkout. The webhook that activates the workspace can
     land after Stripe sends the customer here, and a customer who has just
     paid must never read "SUSPENDED" or a free-trial banner on the first page
     they see. One live pull on this one query string, the same exception the
     Connect return below makes. The app layout above this page has already
     read the workspace's status by now, and client-side navigation never
     re-renders a shared layout, so a stale trial banner would outlive the
     purchase until a full reload. Redirecting once, without the query string,
     has the layout read the synced row. If Stripe is unreachable the redirect
     still happens, the page renders from the row, and the webhook or the
     nightly reconcile finishes the job. */
  const query = await searchParams;
  if (query?.billing === "success") {
    try {
      await syncTenantBilling(ctx.tenantId, getStripeClient());
    } catch (error) {
      logError({ route: "GET /app/settings (checkout return sync)" }, error);
    }
    redirect("/app/settings");
  }

  const creditsResult =
    query?.credits === "success" || query?.credits === "canceled" ? query.credits : null;

  const tenant = await withTenant(ctx, () =>
    prisma.tenant.findUnique({
      where: { id: ctx.tenantId },
      select: {
        planTier: true,
        status: true,
        stripeCustomerId: true,
        stripeSubscriptionId: true,
        currentPeriodEnd: true,
        cancelAt: true,
        trialEndsAt: true,
        subscriptionTrialEnd: true,
        slug: true,
        createdAt: true,
        foundingGrantedAt: true,
        storageKibUsed: true,
        freeReleasedAt: true,
      },
    }),
  );
  if (!tenant) redirect("/sign-in");

  /* One indexed read of the workspace's own row. Deliberately NOT a call out
     to Stripe: a settings page that blocks on a third-party round trip fails
     whenever Stripe is slow, and the card's own "Check status" button pulls
     the live account when the owner actually wants it.

     The exception is the moment the owner lands back from Stripe onboarding.
     `account.updated` can arrive after that redirect, so a mirror-only read
     would tell someone who just finished that they had not. One live pull on
     that one query string, and it falls back to the mirror if Stripe is
     unreachable rather than failing the whole settings page. */
  const returningFromStripe = query?.stripe_connect === "return";
  const account = isTenantAdmin
    ? await withTenant(ctx, async () => {
        if (returningFromStripe) {
          try {
            return await refreshPaymentAccount();
          } catch (error) {
            logError({ route: "GET /app/settings (stripe connect refresh)" }, error);
          }
        }
        return getPaymentAccountView();
      })
    : null;
  const depositAccount = account
    ? {
        connected: account.connected,
        stripeAccountId: account.stripeAccountId,
        state: account.status.state,
        ready: account.status.ready,
        payoutsReady: account.status.payoutsReady,
        summary: account.status.summary,
        nextStep: account.status.nextStep,
        statusSyncedAt: account.statusSyncedAt?.toISOString() ?? null,
      }
    : null;

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Plan & Billing"
        summary="What your company pays for, how many user seats it holds, and when it renews. Fringes and client deposits live here too. Your company profile and connected tools live in Company Settings."
      />

      {/* Six stacked sections ran this page to 1,974px, and the one a producer
          came for, what the workspace pays, sat above five they will open once
          and never again. Each section is a disclosure now, closed except
          billing, so the page reads as the list of what is configurable here
          and opening one is a decision. Five since the QuickBooks panel moved
          to /app/system/integrations, which is where it could be used. */}
      <div>
        <details className="paper-disclosure" open>
          <summary>
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Billing
            </h2>
            <p className="text-muted text-sm mt-1 pr-6">
              Workspace subscription, user capacity, invoices, and payment method.
            </p>
          </summary>
          <div className="pb-5 pt-1">
            <Suspense fallback={<BillingSettingsSkeleton canManage={ctx.role === "OWNER"} />}>
              <BillingSection ctx={ctx} tenant={tenant} canManage={ctx.role === "OWNER"} />
            </Suspense>
          </div>
        </details>

        <details className="paper-disclosure" open={creditsResult !== null}>
          <summary>
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              AI credits
            </h2>
            <p className="text-muted text-sm mt-1 pr-6">
              Your AI balance, what adds to it, and credit packs.
            </p>
          </summary>
          <div className="pb-5 pt-1">
            <Suspense fallback={<AiCreditsSkeleton />}>
              <AiCreditsSection
                ctx={ctx}
                canManage={ctx.role === "OWNER"}
                checkoutResult={creditsResult}
              />
            </Suspense>
          </div>
        </details>

        {isTenantAdmin ? (
          <details className="paper-disclosure">
            <summary>
              <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                Company Profile
              </h2>
              <p className="text-muted text-sm mt-1 pr-6">
                Company name, logo, accent, document delivery defaults, and
                supported client-document branding have one controlled writer.
              </p>
            </summary>
            <div className="pb-5 pt-1">
              <Link
                href="/app/system/workspace"
                className="inline-flex border border-card-border px-4 py-3 text-xs uppercase tracking-widest text-foreground hover:border-muted"
              >
                Manage company profile
              </Link>
            </div>
          </details>
        ) : null}

        <details className="paper-disclosure">
          <summary>
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Fringes
            </h2>
            <p className="text-muted text-sm mt-1 pr-6">
              Applied to crew + cast spend so margin reflects the real cost of
              labor, not just stated rates.
            </p>
          </summary>
          <div className="pb-5 pt-1">
            <BurdenSettings />
          </div>
        </details>

        {depositAccount ? (
          <details className="paper-disclosure">
            <summary>
              <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                Client deposits
              </h2>
              <p className="text-muted text-sm mt-1 pr-6">
                Connect Stripe so a client can pay a deposit from the invoice link
                instead of mailing a check. Charges land on your own Stripe
                account and pay out to your bank.
              </p>
            </summary>
            <div className="pb-5 pt-1">
              <DepositCollectionSettings initial={depositAccount} />
            </div>
          </details>
        ) : null}

        {isTenantAdmin ? (
          <details className="paper-disclosure">
            <summary>
              <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                Connected apps
              </h2>
              <p className="text-muted text-sm mt-1 pr-6">
                Connect apps so the Assistant Producer can use their tools.
                Each tenant&apos;s connections are isolated and encrypted at
                rest.
              </p>
            </summary>
            <div className="pb-5 pt-1">
              <McpIntegrationsCard />
            </div>
          </details>
        ) : null}
      </div>
    </AdminPaperPage>
  );
}
