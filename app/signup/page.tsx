import Link from "next/link";
import { redirect } from "next/navigation";
import { SignupForm } from "./SignupForm";
import { trialDays } from "@/lib/signup/service";
import {
  FOUNDING_CAP,
  foundingSpotsLeft,
  normalizeReferrerSlug,
  offeredTrialDays,
} from "@/lib/billing/founding";
import { parsePlanIntent, planIntentLabel, withPlanIntent } from "@/lib/billing/plan-intent";
import { AuthPage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { formatPlanPrice, THE_PLAN } from "@/lib/billing/catalog";

export const metadata = {
  title: "Start a workspace · Production Engine",
  // Auth surfaces stay out of search regardless of MARKETING_INDEXABLE;
  // without this the page inherits the root layout's marketingRobots().
  robots: { index: false, follow: false },
};

/**
 * Self-serve signup (owner decision 2026-07-31, reversing the 2026-07-09
 * provision-by-hand rule). The page stays behind the root layout's noindex,
 * which is deliberate: the door opens, the marketing site stays dark.
 */
export const dynamic = "force-dynamic";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  // Set when a signed-out visitor picked a plan on /pricing. Checkout opens
  // for it once the workspace exists, so the page says so instead of
  // promising a trial with no card.
  const plan = parsePlanIntent(query.plan, query.interval);
  const days = await offeredTrialDays(trialDays());
  const spotsLeft = await foundingSpotsLeft();
  const founding = !plan && spotsLeft > 0;
  // Every new account is a paid account (owner decision 2026-11-17): with no
  // plan and no founding spot to claim, there is nothing to sign up for here
  // yet, so the visitor picks a plan first and comes back with it.
  if (!plan && !founding) redirect("/pricing");
  return (
    <AuthPage
      title={plan ? "Create your workspace" : founding ? "Claim your founding spot" : "Start your free trial"}
      lead={
        plan
          ? `You picked ${planIntentLabel(plan)}. Once you confirm your email, checkout opens for it.`
          : founding
            ? `Production Engine free until your clients pay you, up to a year. Then ${formatPlanPrice(THE_PLAN.monthlyCents)} a month for the whole team. No card. ${spotsLeft} of ${FOUNDING_CAP} spots left.`
            : `${days} days free on your own work. No card to start.`
      }
      aside={
        <>
          <p className={site.authAside}>
            Already have an account?{" "}
            <Link href={withPlanIntent("/sign-in", plan)} className={site.inlineLink}>
              Sign in
            </Link>
          </p>
          <p className={site.authAside}>
            Want a walkthrough first?{" "}
            <Link href="/request-access" className={site.inlineLink}>
              Book a demo
            </Link>
          </p>
        </>
      }
    >
      <SignupForm
        trialDays={days}
        plan={plan}
        founding={founding}
        referrerSlug={normalizeReferrerSlug(query.ref)}
      />
    </AuthPage>
  );
}
