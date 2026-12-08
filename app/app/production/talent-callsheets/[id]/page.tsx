/**
 * Redirect shim. The talent call sheet editor moved under the project route
 * tree at /app/production/projects/[id]/talent-callsheets/[talentCallSheetId]
 * so it inherits the ProjectShell header from the projects/[id] layout instead
 * of rendering headerless. Old bookmarks and shared links land here and bounce
 * to the nested route.
 */

import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

async function LegacyTalentCallSheetRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

// PE seam: findFirst so the tenant-scope Prisma extension applies.
  const callSheet = await prisma.talentCallSheet.findFirst({
    where: { id },
    select: { projectId: true },
  });

  if (!callSheet) notFound();

  return redirect(`/app/production/projects/${callSheet.projectId}/talent-callsheets/${id}`);
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function LegacyTalentCallSheetRedirectScoped(...args: Parameters<typeof LegacyTalentCallSheetRedirect>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => LegacyTalentCallSheetRedirect(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
