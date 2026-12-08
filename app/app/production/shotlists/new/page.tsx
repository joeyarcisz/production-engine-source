/**
 * Redirect shim. Shot list creation moved under the project route tree at
 * /app/production/projects/[id]/shotlists/new so it inherits the ProjectShell
 * header from the projects/[id] layout. This shim keeps every old bookmark and
 * link working:
 *
 *   ?projectId=X -> nested new for that project
 *   no params    -> projects list (creation is project-initiated)
 */

import { redirect } from "next/navigation";

export default async function LegacyNewShotListRedirect({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string }>;
}) {
  const { projectId } = await searchParams;

  if (projectId) {
    return redirect(`/app/production/projects/${encodeURIComponent(projectId)}/shotlists/new`);
  }

  // No project to forward to, so the Projects list has to say why it is being
  // shown. Without `?pick=` this lands somebody on a list with no explanation,
  // which reads as the button having failed.
  return redirect("/app/production/projects?pick=shotlist");
}
