/**
 * Redirect shim. The shoot day editor moved under the project route tree at
 * /app/production/projects/[id]/schedule/[scheduleDayId] so it inherits the
 * ProjectShell header from the projects/[id] layout instead of rendering
 * headerless. Old bookmarks and shared links land here and bounce to the
 * nested route.
 */

import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

async function LegacyScheduleDayRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // PE seam: scoped findFirst over bare findUnique for a caller-supplied id.
  const scheduleDay = await prisma.scheduleDay.findFirst({
    where: { id },
    select: { projectId: true },
  });

  if (!scheduleDay) notFound();

  return redirect(`/app/production/projects/${scheduleDay.projectId}/schedule/${id}`);
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function LegacyScheduleDayRedirectScoped(
  ...args: Parameters<typeof LegacyScheduleDayRedirect>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    LegacyScheduleDayRedirect(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
