/**
 * Redirect shim. Call sheet creation moved under the project route tree at
 * /app/production/projects/[id]/callsheets/new so it inherits the
 * ProjectShell header from the projects/[id] layout. This shim keeps every
 * old bookmark and link working:
 *
 *   ?projectId=X                 -> nested new for that project
 *   ?scheduleDayId=Y (no project) -> resolve the day's project, then nested new
 *   no params                    -> projects list (creation is project-initiated)
 */

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

async function LegacyNewCallSheetRedirect({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string; scheduleDayId?: string }>;
}) {
  const { projectId, scheduleDayId } = await searchParams;

  if (projectId) {
    return redirect(
      `/app/production/projects/${encodeURIComponent(projectId)}/callsheets/new${
        scheduleDayId ? `?scheduleDayId=${encodeURIComponent(scheduleDayId)}` : ""
      }`,
    );
  }

  if (scheduleDayId) {
    // PE seam: findFirst so the tenant-scope Prisma extension applies.
    const day = await prisma.scheduleDay.findFirst({
      where: { id: scheduleDayId },
      select: { projectId: true },
    });
    if (day) {
      return redirect(
        `/app/production/projects/${day.projectId}/callsheets/new?scheduleDayId=${encodeURIComponent(scheduleDayId)}`,
      );
    }
  }

  // No project to forward to, so the Projects list has to say why it is being
  // shown. Without `?pick=` this lands somebody on a list with no explanation,
  // which reads as the button having failed.
  return redirect("/app/production/projects?pick=callsheet");
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function LegacyNewCallSheetRedirectScoped(...args: Parameters<typeof LegacyNewCallSheetRedirect>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => LegacyNewCallSheetRedirect(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
