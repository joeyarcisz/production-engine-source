import { notFound } from "next/navigation";
import { loadPersonDetail } from "@/lib/people/detail-loader";
import ActivitySection from "../sections/ActivitySection";

export const metadata = { title: "Contact activity · Production Engine" };

/**
 * Activity tab. Shows the full per-Person activity log on its own surface.
 * The Overview tab also renders this section at the bottom; producers who
 * land here directly skip every other section.
 */
async function PersonActivityTabPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await loadPersonDetail(id);
  if (!data) notFound();
  return <ActivitySection activities={data.activities} personId={id} />;
}


/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function PersonActivityTabPageScoped(
  props: Parameters<typeof PersonActivityTabPage>[0]
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => PersonActivityTabPage(props));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
