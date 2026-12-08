/**
 * Redirect shim. Talent call sheet creation moved under the project route tree
 * at /app/production/projects/[id]/talent-callsheets/new so it inherits the
 * ProjectShell header from the projects/[id] layout. This shim keeps every old
 * bookmark and link working:
 *
 *   ?projectId=X (+ optional ?scheduleDayId=Y) -> nested new for that project
 *   no params                                  -> projects list
 */

import { redirect } from "next/navigation";

async function LegacyNewTalentCallSheetRedirect({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string; scheduleDayId?: string }>;
}) {
  const { projectId, scheduleDayId } = await searchParams;

  if (projectId) {
    return redirect(
      `/app/production/projects/${encodeURIComponent(projectId)}/talent-callsheets/new${
        scheduleDayId ? `?scheduleDayId=${encodeURIComponent(scheduleDayId)}` : ""
      }`,
    );
  }

  // No project to forward to, so the Projects list has to say why it is being
  // shown. Without `?pick=` this lands somebody on a list with no explanation,
  // which reads as the button having failed.
  return redirect("/app/production/projects?pick=talent-callsheet");
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function LegacyNewTalentCallSheetRedirectScoped(...args: Parameters<typeof LegacyNewTalentCallSheetRedirect>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => LegacyNewTalentCallSheetRedirect(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
