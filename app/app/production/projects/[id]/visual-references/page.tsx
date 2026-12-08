import ReferenceWorkspace from "@/components/admin/production/creative/ReferenceWorkspace";

export const metadata = { title: "Visual references · Production Engine" };

async function VisualReferencesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <ReferenceWorkspace
      projectId={id}
      title="Visual References"
      subtitle="Moodboards, lighting and framing references, commercial refs. File uploads or external URLs."
      categories={["REFERENCE", "MOOD"]}
      addLabel="Add reference"
      titlePlaceholder="Lighting ref · soft side key"
      visualMode
    />
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function VisualReferencesPageScoped(
  ...args: Parameters<typeof VisualReferencesPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => VisualReferencesPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
