/**
 * Client-facing printable copy of a shared estimate.
 *
 * The portal at /estimate/[token] is the interactive surface: it carries the
 * approve and request-changes actions. This is the same estimate as a
 * document, for printing, saving to PDF, or forwarding internally, and it
 * renders the SAME EstimatePrintBody the producer previews at
 * /app/estimates/[id]/preview.
 */

import { notFound } from "next/navigation";
import Link from "next/link";
import PrintNowButton from "@/components/shared/PrintNowButton";
import { prisma } from "@/lib/prisma";
import { ESTIMATE_PRINT_INCLUDE, EstimatePrintBody } from "@/lib/estimate-print";
import { isViewTokenExpired } from "@/lib/estimate-portal";
import { PrintExpiredState } from "@/components/shared/PrintDocShell";
import { resolveEstimatePortalToken } from "@/lib/public-tokens";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { withTenant } from "@/lib/tenant-context";

export const dynamic = "force-dynamic";

// Match the noindex posture of the portal it prints. A shared link leaking
// priced collateral into a search index is the failure this prevents.
export const metadata = {
  title: "Production Estimate",
  robots: { index: false, follow: false },
};

async function EstimatePrintPageInner({
  token,
  estimateId,
}: {
  token: string;
  estimateId: string;
}) {
  const brand = await getWorkspaceBrand();

  const estimate = await prisma.estimate.findFirst({
    where: { id: estimateId, viewToken: token },
    include: ESTIMATE_PRINT_INCLUDE,
  });

  if (!estimate) notFound();

  // The printable copy honours the same token expiry the portal does.
  // Otherwise it would be a way around a revoked link.
  if (isViewTokenExpired(estimate.viewTokenExpiresAt)) {
    return <PrintExpiredState label="Estimate" brand={brand} />;
  }

  return (
    <>
      <div className="flex items-center justify-between gap-4 bg-black px-4 py-3 print:hidden">
        <Link
          href={`/estimate/${token}`}
          className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
        >
          Back to estimate
        </Link>
        <PrintNowButton />
      </div>
      <EstimatePrintBody
        estimate={estimate}
        brand={brand}
        sentWithFrom={brand.showPoweredByOnPublicPages ? "estimate" : null}
      />
    </>
  );
}

/**
 * PE seam: a session-less public surface, so runPageInTenantScope cannot
 * provide the scope. The caller is a client with no session, or a signed-in
 * producer whose session names a DIFFERENT workspace. The token names the
 * tenant: resolve it unscoped through the sanctioned lib/public-tokens
 * crossing, then run the whole body inside that tenant.
 */
export default async function EstimatePrintPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!token || token.length !== 64) notFound();

  const resolved = await resolveEstimatePortalToken(token);
  if (!resolved || resolved.matched !== "viewToken") notFound();

  return withTenant({ tenantId: resolved.tenantId }, () =>
    EstimatePrintPageInner({ token, estimateId: resolved.estimateId }),
  );
}
