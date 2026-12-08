import { redirect } from "next/navigation";
/**
 * Creator deals are worked inside the budget command center's Build panel,
 * which carries the creator packages and their own overview / money /
 * deliverables / rights / payments / contracts / AICP / risk views. The donor
 * lifts one deal into its own route; this URL resolves to the panel that holds
 * every deal on the project.
 *
 * `creatorId` is intentionally dropped rather than passed on: the panel selects
 * a deal through its own state, and inventing a query key the Build panel does
 * not read would look like deep-linking while doing nothing.
 */
export default async function CreatorDealRoute({
  params,
}: {
  params: Promise<{ id: string; creatorId: string }>;
}) {
  const { id } = await params;
  redirect(`/app/production/projects/${id}?tab=budget&panel=build`);
}
