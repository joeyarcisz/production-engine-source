import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { getPageTenant } from "@/lib/app-auth";
import { readEstimatorRateSources } from "@/lib/rate-cards";
import { withTenant } from "@/lib/tenant-context";
import { AppEstimatorClient } from "./AppEstimatorClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI Estimate · Production Engine" };

// Auth is owned by the middleware and the server seam (lib/app-auth).
//
// The rate sourcing is read here so the page can stop promising that
// generation "prices on your company's rate card" to a workspace whose card
// holds no price. It reads readEstimatorRateSources rather than
// countPricedRates: the second counts the rate catalog too, and the estimator
// prompt cannot read the rate catalog, so this page used to print "PRICED ON
// YOUR RATES" over an estimate built entirely from market baselines.
//
// RateCard and CatalogItem are [SCOPED] models, so the read has to happen
// inside a tenant scope: a page render carries none of its own and the query
// throws without one. The await sits INSIDE withTenant because Prisma queries
// execute on await, not where they are written.
export default async function AppEstimatorPage() {
  const page = await getPageTenant();
  const sources = page
    ? await withTenant(
        {
          tenantId: page.ctx.tenantId,
          userId: page.ctx.userId,
          role: page.ctx.role,
          accessibleProjectIds: page.ctx.accessibleProjectIds,
        },
        () => readEstimatorRateSources(),
      )
    : null;

  return (
    <AdminPaperPage width="wide">
      <AppEstimatorClient
        pricesOnYourRates={sources ? !sources.pricesOnBaselines : true}
      />
    </AdminPaperPage>
  );
}
