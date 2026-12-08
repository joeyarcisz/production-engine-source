import ReferenceWorkspace from "@/components/admin/production/creative/ReferenceWorkspace";

export const metadata = { title: "Creative notes · Production Engine" };

async function CreativeNotesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <ReferenceWorkspace
      projectId={id}
      title="Creative Notes"
      subtitle="Fast scratchpad for director, producer, and client notes. Briefs, decisions, follow-ups."
      categories={["BRIEF", "OTHER"]}
      addLabel="Add note"
      titlePlaceholder="Client brief recap · 2026-05-18"
    />
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function CreativeNotesPageScoped(
  ...args: Parameters<typeof CreativeNotesPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => CreativeNotesPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
