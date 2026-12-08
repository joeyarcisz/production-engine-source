import { notFound } from "next/navigation";
import ClosedProjectNotice from "@/components/wrap/ClosedProjectNotice";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import { Suspense } from "react";
import NewTalentCallSheetForm from "./NewTalentCallSheetForm";

export const metadata = { title: "New talent call sheet · Production Engine" };

// The project is fixed by the route segment; the form no longer renders a
// project picker. Suspense stays because the form reads ?scheduleDayId= via
// useSearchParams for the schedule-day prefill. ProjectShell comes from the
// projects/[id] layout above.
async function NewTalentCallSheetPage({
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
        action="add a talent call sheet"
      />
    );
  }
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-muted text-sm">Loading...</div>
      }
    >
      <NewTalentCallSheetForm projectId={id} />
    </Suspense>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function NewTalentCallSheetPageScoped(
  ...args: Parameters<typeof NewTalentCallSheetPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    NewTalentCallSheetPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
