import { prisma } from "@/lib/prisma";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import { notFound, redirect } from "next/navigation";
import SeedBriefButton from "@/components/admin/SeedBriefButton";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { getReadableProject } from "@/lib/project-utils";
import { isWrapReadOnly } from "@/lib/wrap-access";

export const metadata = { title: "Bids · Production Engine" };

export default async function ProjectEngineRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { id } = await params;
  return withTenant(page.ctx, async () => {
    const project = await getReadableProject(id, {
      where: { tenantId: page.ctx.tenantId },
      select: { id: true, name: true, deletedAt: true },
    });
    if (!project) notFound();
    const brief = await prisma.brief.findFirst({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (brief) redirect(`/app/project-engine/briefs/${brief.id}`);
    return (
      <AdminPaperPage width="standard">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
          Bids
        </h1>
        <div className="mt-8 max-w-2xl space-y-4 rounded-md border border-card-border bg-card p-6">
          <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-white">
            No brief linked to this project
          </h2>
          {isWrapReadOnly(project) ? (
            // The seed route refuses a closed job, so the button would only fail.
            <p className="text-sm text-chrome">
              This project is closed. Reopen it from Wrap to bring it into Bids.
            </p>
          ) : (
            <>
              <p className="text-sm text-chrome">
                Bring this project into Bids to generate a scope packet
                and estimate from its current details.
              </p>
              <SeedBriefButton projectId={project.id} />
            </>
          )}
        </div>
      </AdminPaperPage>
    );
  });
}
