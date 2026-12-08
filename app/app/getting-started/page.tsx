import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { OnboardingHub } from "@/components/onboarding/OnboardingHub";
import { getOnboardingSnapshot } from "@/lib/onboarding";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { getPageTenant } from "@/lib/app-auth";
import { isWritable } from "@/lib/billing/enforcement";
import { requireTenant, withTenant } from "@/lib/tenant-context";

// The separator matches the seventeen existing app pages that use "·".
export const metadata: Metadata = {
  title: "Getting Started · Production Engine",
};

async function GettingStartedPage() {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const snapshot = await withTenant(
    { ...requireTenant(), writable: isWritable(page.ctx.status) },
    () => getOnboardingSnapshot(),
  );

  return (
    <AdminPaperPage width="standard">
      <OnboardingHub initialSnapshot={snapshot} />
    </AdminPaperPage>
  );
}

export default async function GettingStartedPageScoped() {
  const rendered = await runPageInTenantScope(GettingStartedPage);
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
