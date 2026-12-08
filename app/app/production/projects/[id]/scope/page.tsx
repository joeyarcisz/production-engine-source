import { prisma } from "@/lib/prisma";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import { notFound, redirect } from "next/navigation";
import SeedBriefButton from "@/components/admin/SeedBriefButton";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ProjectScopeEditor from "@/components/admin/production/ProjectScopeEditor";
import { isWritable } from "@/lib/billing/enforcement";
import { getReadableProject } from "@/lib/project-utils";
import { isWrapReadOnly } from "@/lib/wrap-access";

export const metadata = { title: "Project scope · Production Engine" };

export default async function ScopeView({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { id } = await params;
  return withTenant(page.ctx, async () => {
    // A closed job reads its scope; it is not edited (lib/wrap-access.ts).
    const project = await getReadableProject(id, {
      where: { tenantId: page.ctx.tenantId },
      select: { id: true, description: true, deliverableNotes: true, notes: true, deletedAt: true, _count: { select: { scheduleDays: true } } },
    });
    if (!project) notFound();
    const writable = isWritable(page.ctx.status) && !isWrapReadOnly(project);
    const brief = await prisma.brief.findFirst({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (brief) redirect(`/app/project-engine/briefs/${brief.id}`);
    return (
      <AdminPaperPage width="standard">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
          Scope
        </h1>
        <ProjectScopeEditor projectId={project.id} initialFields={{ description: project.description, deliverableNotes: project.deliverableNotes, notes: project.notes }} writable={writable} hasScheduleDays={project._count.scheduleDays > 0} />
        {writable && <details className="mt-6 max-w-3xl border-t border-card-border pt-4 text-sm text-muted">
          <summary className="cursor-pointer text-chrome">Optional: develop this brief in Bids</summary>
          <p className="my-3 leading-relaxed">Use the saved project details as a starting point for scope and estimate work. You can plan this project directly without this step.</p>
          <SeedBriefButton projectId={project.id} label="Open in Bids" />
        </details>}
      </AdminPaperPage>
    );
  });
}
