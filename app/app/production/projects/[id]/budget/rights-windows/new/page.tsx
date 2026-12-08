import { redirect } from "next/navigation";
/**
 * Usage rights are created from the budget command center's Protect panel,
 * which is where a project's rights windows are listed and priced. The donor
 * routes that form; this URL resolves to the panel that owns it.
 */
export default async function NewBudgetRightsWindowRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/app/production/projects/${id}?tab=budget&panel=protect`);
}
