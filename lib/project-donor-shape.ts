/**
 * PE seam (GLM Admin clone, module 3): donor Project.title is Project.name in
 * the twin schema, and donor budgetLow/budgetHigh Float dollars are
 * budgetLowCents/budgetHighCents integer columns (C2). Routes query the twin
 * columns verbatim-shaped and re-expose the donor payload keys HERE, exactly
 * once, at the response boundary: donor UI keeps reading `title` and dollar
 * budget bands.
 */
export function projectDonorShape<
  T extends {
    name?: string | null;
    budgetLowCents?: number | null;
    budgetHighCents?: number | null;
  },
>(row: T) {
  return {
    ...row,
    title: row.name ?? null,
    budgetLow: row.budgetLowCents != null ? row.budgetLowCents / 100 : null,
    budgetHigh: row.budgetHighCents != null ? row.budgetHighCents / 100 : null,
  };
}
