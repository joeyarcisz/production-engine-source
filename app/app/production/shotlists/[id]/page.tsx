/**
 * Redirect shim. The shot list editor moved under the project route tree at
 * /app/production/projects/[id]/shotlists/[shotListId] so it inherits the
 * ProjectShell header from the projects/[id] layout instead of rendering
 * headerless. Old bookmarks and shared links land here and bounce to the
 * nested route. The sibling field/ route intentionally stays at this path: it
 * is the chrome-free field checklist and must not pick up the project layout.
 */

import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

async function LegacyShotListRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // PE seam: scoped findFirst over bare findUnique for a caller-supplied id.
  const shotList = await prisma.shotList.findFirst({
    where: { id },
    select: { projectId: true },
  });

  if (!shotList) notFound();

  return redirect(`/app/production/projects/${shotList.projectId}/shotlists/${id}`);
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function LegacyShotListRedirectScoped(
  ...args: Parameters<typeof LegacyShotListRedirect>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    LegacyShotListRedirect(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
