import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ClosedProjectBanner from "@/components/wrap/ClosedProjectBanner";
import { notFound } from "next/navigation";
import OpenIssueForm from "@/components/admin/wrap/OpenIssueForm";
import WrapIssuesList from "@/components/admin/wrap/WrapIssuesList";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "Project wrap issues · Production Engine" };

async function ProjectWrapIssuesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // getWrapProject, NOT getActiveProject: closing a project writes `deletedAt`,
  // and getActiveProject filters on `deletedAt: null`, so this page used to 404
  // the instant the producer pressed Close. Wrap has to survive its own
  // terminal action, because these records are the artifacts OF closing.
  const project = await getWrapProject(id);
  if (!project) notFound();
  const readOnly = isWrapReadOnly(project);

  return (
    <AdminPaperPage width="wide">
      {readOnly && (
        <ClosedProjectBanner
          projectId={project.id}
          closedAt={(project.closedAt ?? project.deletedAt)?.toISOString() ?? null}
        />
      )}
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Wrap: Issues
        </h1>
        <p className="text-xs text-muted mt-1">
          High-severity open issues are useful to review before billing.
        </p>
      </header>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Open a new issue
        </h2>
        <OpenIssueForm projectId={project.id} />
      </section>

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Issue log
        </h2>
        <WrapIssuesList projectId={project.id} />
      </section>
    </AdminPaperPage>
  );
}

export default async function ProjectWrapIssuesPageScoped(
  ...args: Parameters<typeof ProjectWrapIssuesPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    ProjectWrapIssuesPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
