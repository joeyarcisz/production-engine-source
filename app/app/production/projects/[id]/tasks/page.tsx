import { getReadableProject } from "@/lib/project-utils";
import { notFound } from "next/navigation";
import ProjectTasksClient from "./ProjectTasksClient";

export const metadata = { title: "Project tasks · Production Engine" };

async function ProjectTasksPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const project = await getReadableProject(id, {
    where: { id },
    select: { id: true, name: true },
  });

  if (!project) notFound();

  // ProjectShell comes from the projects/[id] layout above this route, so the
  // task board now renders with the project header instead of headerless.
  return (
    <ProjectTasksClient project={{ id: project.id, title: project.name }} />
  );
}

export default async function ProjectTasksPageScoped(
  ...args: Parameters<typeof ProjectTasksPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectTasksPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
