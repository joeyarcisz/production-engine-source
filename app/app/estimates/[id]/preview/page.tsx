/**
 * Producer-side Print Estimate view.
 *
 * Renders the same printable document the client receives at
 * /estimate/[token]/print, fetched by id and gated by the app layout's session
 * check. A producer uses this to print or PDF an estimate without minting or
 * sharing a client token, and to see exactly what a shared link will show.
 */

import { notFound } from "next/navigation";
import Link from "next/link";
import PrintNowButton from "@/components/shared/PrintNowButton";
import { prisma } from "@/lib/prisma";
import { ESTIMATE_PRINT_INCLUDE, EstimatePrintBody } from "@/lib/estimate-print";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Estimate preview · Production Engine",
  robots: { index: false, follow: false },
};

async function EstimatePreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // PE seam: findFirst so the tenant-scope Prisma extension applies. A bare-id
  // findUnique would reach across workspaces.
  const estimate = await prisma.estimate.findFirst({
    where: { id },
    include: ESTIMATE_PRINT_INCLUDE,
  });

  if (!estimate) notFound();

  return (
    <>
      {/* Screen-only bar. print:hidden keeps it off the paper and out of a PDF,
          so the printed page is the client's document and nothing else. */}
      <div className="flex items-center justify-between gap-4 bg-black px-4 py-3 print:hidden">
        <Link
          href={`/app/estimates/${id}`}
          className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
        >
          Back to estimate
        </Link>
        <PrintNowButton />
      </div>
      <EstimatePrintBody estimate={estimate} />
    </>
  );
}

/** PE page seam: the body runs inside the caller's tenant scope. */
export default async function EstimatePreviewPageScoped(
  ...args: Parameters<typeof EstimatePreviewPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => EstimatePreviewPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
