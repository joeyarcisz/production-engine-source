import { notFound } from "next/navigation";
import ClosedProjectNotice from "@/components/wrap/ClosedProjectNotice";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import NewShotListForm from "./NewShotListForm";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "New shot list · Production Engine" };

// The project is fixed by the route segment; the form no longer renders a
// project picker. ProjectShell comes from the projects/[id] layout above,
// which serves closed projects now, so this page carries its own guard.
async function NewShotListPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getWrapProject(id);
  if (!project) notFound();
  if (isWrapReadOnly(project)) {
    return (
      <ClosedProjectNotice
        projectId={project.id}
        closedAt={project.closedAt ?? project.deletedAt}
        action="add a shot list"
      />
    );
  }
  return (
    <AdminPaperPage width="standard">
      <NewShotListForm projectId={id} />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function NewShotListPageScoped(
  ...args: Parameters<typeof NewShotListPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => NewShotListPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
