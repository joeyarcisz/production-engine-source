import { getActiveProject } from "@/lib/project-utils";
import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import TeamReviewClient from "./TeamReviewClient";

export const metadata = { title: "Review · Production Engine" };

async function TeamReviewPage({
  params,
}: {
  params: Promise<{ id: string; deliverableId: string }>;
}) {
  const { id, deliverableId } = await params;
  // PE seam: donor Project.title is Project.name here (module 3).
  const project = await getActiveProject(id, {
    where: { id },
    select: { id: true, name: true, status: true, deletedAt: true },
  });
  if (!project) notFound();
  if (project.deletedAt !== null) notFound();

  const deliverable = await prisma.deliverable.findFirst({
    where: { id: deliverableId, projectId: id },
    select: { id: true },
  });
  if (!deliverable) notFound();

  return (
    <AdminPaperPage width="wide">
      <TeamReviewClient projectId={project.id} deliverableId={deliverableId} />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function TeamReviewPageScoped(...args: Parameters<typeof TeamReviewPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => TeamReviewPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
