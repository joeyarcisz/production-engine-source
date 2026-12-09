import Link from "next/link";
import { SignInForm } from "./SignInForm";
import { AuthPage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { parsePlanIntent, planIntentLabel, withPlanIntent } from "@/lib/billing/plan-intent";
import { getPageTenant } from "@/lib/app-auth";

// Any failure here reads as signed out, which shows the form (the page as it was).
async function signedInEmail(): Promise<string | null> {
  try {
    return (await getPageTenant())?.email ?? null;
  } catch {
    return null;
  }
}

export const metadata = {
  title: "Sign in · Production Engine",
  // Auth surfaces stay out of search regardless of MARKETING_INDEXABLE;
  // without this the page inherits the root layout's marketingRobots().
  robots: { index: false, follow: false },
};

/**
 * Native sign-in (owner decision 2026-07-09: no Clerk). Email + password
 * checked against AuthUser via /api/auth/login; the form is server-framed so
 * the page always renders designed content.
 *
 * The main thing it reads from its URL is a plan picked on /pricing, carried
 * here by someone who already has an account. It goes through parsePlanIntent
 * like every other stop on that road, so the URL never names a destination:
 * after sign-in the browser goes to Stripe Checkout for that plan or to the
 * workspace, and nowhere else.
 *
 * The other is `continue=connect`, set by /oauth/sign-in when someone is
 * connecting Claude (or another assistant) while signed out. It names no
 * destination either: sign-in then goes to /oauth/continue, which reads the
 * waiting request from a cookie and validates it again.
 *
 * This page is served no-store, so pressing Back from Stripe Checkout reloads
 * it fresh. Only when the URL carries a plan does it read the session on the
 * server, so a returning customer who is already signed in sees that instead
 * of being asked to sign in again; without a plan the page is unchanged.
 */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const plan = parsePlanIntent(query.plan, query.interval);
  const connecting = !plan && query.continue === "connect";
  const email = plan ? await signedInEmail() : null;
  const resetWithMfa = query.reset === "mfa";
  return (
    <AuthPage
      title="Sign in"
      lead={
        resetWithMfa
          ? "Your password is set. Sign in with it, then enter the code from your authenticator app."
          : connecting
          ? "Sign in to finish connecting your assistant to Production Engine."
          : plan && email
          ? `You picked ${planIntentLabel(plan)}.`
          : plan
            ? `You picked ${planIntentLabel(plan)}. Once you sign in, checkout opens for it.`
            : undefined
      }
      aside={
        email ? undefined : (
          <p className={site.authAside}>
            No workspace yet?{" "}
            <Link href={withPlanIntent(plan ? "/signup" : "/pricing", plan)} className={site.inlineLink}>
              {plan ? "Create one" : "See plans"}
            </Link>
          </p>
        )
      }
    >
      <SignInForm plan={plan} signedInEmail={email} continueTo={connecting ? "/oauth/continue" : null} />
    </AuthPage>
  );
}
