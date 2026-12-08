import { redirect } from "next/navigation";
/**
 * Spreadsheet import is a control inside the budget command center's Build
 * panel, backed by POST /api/production/projects/[id]/budget/import-excel. The
 * donor lifted the same job out into its own route; this URL resolves to the
 * panel that owns it rather than duplicating the importer in a second place.
 */
export default async function BudgetImportExcelRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/app/production/projects/${id}?tab=budget&panel=build`);
}
