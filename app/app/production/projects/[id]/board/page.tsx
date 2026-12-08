import { getReadableProject } from "@/lib/project-utils";
import { notFound } from "next/navigation";
import BoardPageClient from "./BoardPageClient";

export const metadata = { title: "Project board · Production Engine" };

async function BoardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // Not getActiveProject: a closed job (Project.deletedAt set by Wrap's
  // Close project) still has to open here read-only, so the board loads
  // through getReadableProject like the rest of the read subtree. The shell
  // (app/app/production/projects/[id]/layout.tsx) already knows the job is
  // closed and hands that down via useProjectClosed(); BoardPageClient reads
  // it to hide write controls, and every board write route refuses a closed
  // project on its own (refuseIfProjectClosed in lib/wrap-access.ts).
  const project = await getReadableProject(id, {
    where: { id },
    /* PE seam: donor Project.title is Project.name (module 3). */ select: { id: true, name: true },
  });

  if (!project) {
    notFound();
  }

  return <BoardPageClient projectId={project.id} projectTitle={project.name} />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function BoardPageScoped(
  ...args: Parameters<typeof BoardPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => BoardPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
