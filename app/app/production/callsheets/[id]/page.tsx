/**
 * Redirect shim. The call sheet editor moved under the project route tree at
 * /app/production/projects/[id]/callsheets/[callSheetId] so it inherits the
 * ProjectShell header from the projects/[id] layout instead of mounting it by
 * hand. Old bookmarks and shared links land here and bounce to the nested
 * route. The sibling preview/ route intentionally stays at this path: it is
 * chrome-free print output and must not pick up the project layout.
 */

import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

async function LegacyCallSheetRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

// PE seam: findFirst so the tenant-scope Prisma extension applies.
  const callSheet = await prisma.callSheet.findFirst({
    where: { id },
    select: { projectId: true },
  });

  if (!callSheet) notFound();

  return redirect(`/app/production/projects/${callSheet.projectId}/callsheets/${id}`);
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function LegacyCallSheetRedirectScoped(...args: Parameters<typeof LegacyCallSheetRedirect>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => LegacyCallSheetRedirect(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
