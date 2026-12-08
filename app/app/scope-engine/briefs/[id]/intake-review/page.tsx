/** Redirect shim. See ../../../page.tsx for why these stopped re-exporting. */
import { redirect } from "next/navigation";

export default async function LegacyScopeEngineIntakeReviewRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/app/project-engine/briefs/${id}/intake-review`);
}
