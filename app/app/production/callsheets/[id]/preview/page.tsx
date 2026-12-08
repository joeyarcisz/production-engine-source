/**
 * Admin-side Preview Output for a CallSheet.
 *
 * Renders the same rich print view that crew/cast see at /cs/[token], but
 * fetched by id and gated by the admin layout's session check. Producers
 * use this to preview the formatted call sheet without minting or
 * sharing a public token.
 *
 * Phase 2 Call Sheet Editor PR B.
 */

import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import {
  CALL_SHEET_PRINT_INCLUDE,
  CallSheetPrintBody,
} from "@/lib/call-sheet-print";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Call sheet preview · Production Engine",
  robots: { index: false, follow: false },
};

async function CallSheetAdminPreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

// PE seam: findFirst so the tenant-scope Prisma extension applies.
  const callSheet = await prisma.callSheet.findFirst({
    where: { id },
    include: CALL_SHEET_PRINT_INCLUDE,
  });

  if (!callSheet) notFound();

  return <CallSheetPrintBody callSheet={callSheet} />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function CallSheetAdminPreviewPageScoped(...args: Parameters<typeof CallSheetAdminPreviewPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => CallSheetAdminPreviewPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
