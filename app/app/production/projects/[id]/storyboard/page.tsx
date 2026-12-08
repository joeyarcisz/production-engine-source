import ReferenceWorkspace from "@/components/admin/production/creative/ReferenceWorkspace";

export const metadata = { title: "Storyboard · Production Engine" };

async function StoryboardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <ReferenceWorkspace
      projectId={id}
      title="Storyboard"
      subtitle="Frame-by-frame visual planning. Upload boards or link to external sequences. Per-shot frames live on Shot Lists."
      categories={["STORYBOARD"]}
      addLabel="Add frame"
      titlePlaceholder="Scene 1 · opening"
      visualMode
    />
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function StoryboardPageScoped(
  ...args: Parameters<typeof StoryboardPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => StoryboardPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
