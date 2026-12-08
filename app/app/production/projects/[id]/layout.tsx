/**
 * Project [id] route layout: provides the shared Production Book project
 * shell (header + Assistant Producer intel band + command bar) to every
 * page in the /app/production/projects/[id]/ subtree.
 *
 * Phase 2 of the project shell redesign (Phase 1 shipped via PRs #295-300,
 * restored by #317). Phase 1 mounted `<ProjectShell>` on a handful of
 * pages individually; Phase 2 lifts that into a single layout so every
 * sub-page inherits the same header without per-page duplication.
 *
 * The layout runs a lean, tenant-scoped identity and lifecycle query. The
 * page below it does its own richer query for its own data; Prisma keeps
 * both fast and the duplication is intentional so we never over-fetch on
 * page-specific concerns at the layout level. If you need to add fields
 * here, only add what the shell header itself renders.
 */

import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { prisma } from "@/lib/prisma";
import { phaseLabel } from "@/lib/project-phase";
import ProjectShell from "@/components/admin/production/project-shell/ProjectShell";
import ProducerIntelSlot from "@/components/admin/production/project-shell/ProducerIntelSlot";

async function ProjectIdLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // Deliberately NOT getActiveProject. That helper filters `deletedAt`, and
  // closing a project writes `deletedAt` on purpose, so the shell 404'd the
  // whole [id] subtree the moment a producer finished a project, wrap pages
  // included. The wrap subtree is the artifacts OF closing: the packet, the
  // closeouts, the archive record, the collections, and the banner carrying
  // the one button that reopens the project. All of it was unreachable from
  // the moment it became relevant. Soft-deletion is list-hiding, not
  // read-authorization; the pages below decide what a closed project may still
  // do (see lib/wrap-access.ts).
  //
  // `findFirst` (not `findUnique`) so the tenant extension scopes the query.
  //
  // The read pages below load through getReadableProject and render a closed
  // job without its edit controls (the shell hands isClosed to them through
  // useProjectClosed). The create forms render ClosedProjectNotice instead,
  // with refuseIfProjectClosed behind each of their POST routes. The legacy
  // `?tab=` workspace at the project root still loads through getActiveProject
  // and 404s a closed job.
  const project = await prisma.project.findFirst({
    where: { id },
    select: {
      id: true,
      // PE seam: donor `title` column is the twin spine `name`.
      name: true,
      clientName: true,
      projectType: true,
      phase: true,
      deletedAt: true,
    },
  });

  if (!project) {
    notFound();
  }

  return (
    <ProjectShell
      projectId={project.id}
      title={project.name}
      clientName={project.clientName}
      projectType={project.projectType}
      // PE seam: twin phase is nullable (pre-module-2 rows); donor default is brief.
      phaseLabel={phaseLabel(project.phase ?? "brief")}
      isClosed={Boolean(project.deletedAt)}
      intelSlot={<ProducerIntelSlot projectId={project.id} />}
    >
      {children}
    </ProjectShell>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProjectIdLayoutScoped(
  ...args: Parameters<typeof ProjectIdLayout>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectIdLayout(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
