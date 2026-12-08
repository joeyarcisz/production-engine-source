/**
 * Redirect shim. The project task board moved under the project route tree at
 * /app/production/projects/[id]/tasks so it inherits the ProjectShell header
 * from the projects/[id] layout instead of rendering headerless. Old bookmarks
 * and shared links land here and bounce to the nested route. The nested page
 * validates the project (notFound if missing), so this shim only reshapes the
 * URL.
 */

import { redirect } from "next/navigation";

export default async function LegacyProjectTasksRedirect({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  redirect(`/app/production/projects/${projectId}/tasks`);
}
