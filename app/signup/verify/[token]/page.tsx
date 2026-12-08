import Link from "next/link";
import { VerifyWorkspaceForm } from "./VerifyWorkspaceForm";
import { AuthPage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { parsePlanIntent, withPlanIntent } from "@/lib/billing/plan-intent";

export const metadata = { title: "Confirm your workspace · Production Engine" };

/**
 * Landing page for the emailed confirmation link.
 *
 * The token is not looked up here. A page that reported "valid" or "expired"
 * before the click would be an oracle for guessing tokens, and the useful
 * answer is the same either way: press the button and find out. The POST
 * behind that button is rate limited and is the only thing that consumes it.
 */
export default async function VerifySignupPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  // A plan picked on /pricing, carried here by the emailed link.
  const query = await searchParams;
  const plan = parsePlanIntent(query.plan, query.interval);

  return (
    <AuthPage
      title="Confirm your workspace"
      aside={
        <p className={site.authAside}>
          <Link href={withPlanIntent("/signup", plan)} className={site.inlineLink}>
            Start over
          </Link>
        </p>
      }
    >
      <VerifyWorkspaceForm token={token} plan={plan} />
    </AuthPage>
  );
}
