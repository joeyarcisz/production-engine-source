import { notFound } from "next/navigation";
import ClosedProjectNotice from "@/components/wrap/ClosedProjectNotice";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import { Suspense } from "react";
import NewCallSheetForm from "./NewCallSheetForm";

export const metadata = { title: "New call sheet · Production Engine" };

// The project is fixed by the route segment; the form no longer renders a
// project picker. Suspense stays because the form reads ?scheduleDayId= via
// useSearchParams for the schedule-day prefill.
async function NewCallSheetPage({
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
        action="add a call sheet"
      />
    );
  }
  return (
    <Suspense
      fallback={
        <div className="p-4 sm:p-6">
          <div className="dashboard-card">
            <div className="dashboard-card-header">
              <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                New Call Sheet
              </h2>
            </div>
            <div className="dashboard-card-body">
              <p className="text-muted text-sm">Loading...</p>
            </div>
          </div>
        </div>
      }
    >
      <NewCallSheetForm projectId={id} />
    </Suspense>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function NewCallSheetPageScoped(
  ...args: Parameters<typeof NewCallSheetPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => NewCallSheetPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
