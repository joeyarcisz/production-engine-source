import { redirect } from "next/navigation";
/**
 * Deliverables are created from the budget command center's Deliver panel,
 * which holds the list they join and the add control itself. The donor routes
 * that form; this URL resolves to the panel so the donor's link, and any
 * bookmark of it, lands where the work happens.
 */
export default async function NewBudgetDeliverableRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/app/production/projects/${id}?tab=budget&panel=deliver`);
}
