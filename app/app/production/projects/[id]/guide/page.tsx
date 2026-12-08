import { notFound } from "next/navigation";
import { getReadableProject } from "@/lib/project-utils";
import { isExampleProject } from "@/lib/example-project";
import ExampleProjectGuideClient from "./ExampleProjectGuideClient";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "Project guide · Production Engine" };

async function ExampleProjectGuidePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isExampleProject(id)) notFound();

  const project = await getReadableProject(id, {
    where: { id },
    select: { id: true },
  });
  if (!project) notFound();

  return (
    <AdminPaperPage width="standard">
      <ExampleProjectGuideClient projectId={project.id} />
    </AdminPaperPage>
  );
}

export default async function ExampleProjectGuidePageScoped(
  ...args: Parameters<typeof ExampleProjectGuidePage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ExampleProjectGuidePage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
