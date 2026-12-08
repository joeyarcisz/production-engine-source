/**
 * Shape the document the way the detail view reads it.
 *
 * A document carries at most one signature and at most one crew invoice, but
 * the columns are one-to-many arrays here, so Prisma hands back `signatures`
 * and `crewInvoices`. The detail view reads `signature` and `crewInvoice`,
 * declared as its own local interface, so the mismatch type-checked on both
 * sides and simply rendered nothing: a fully executed contract showed no
 * signer, no IP and no timestamp, and a crew bill showed no payment status,
 * no paid date and no QuickBooks state.
 *
 * Every response from app/api/documents/[id]/route.ts goes through here so
 * the two halves cannot drift again.
 */
export type LoadedRelations = {
  signatures?: unknown[];
  crewInvoices?: unknown[];
  project?: { id: string; name: string } | null;
};

export function serializeDocument<T extends object>(loaded: T) {
  const document = loaded as T & LoadedRelations;
  const { signatures, crewInvoices, ...rest } = document;
  // Each relation is renamed only when the query actually loaded it. PATCH
  // returns a partial document and the view merges it over what it already
  // has, so emitting a key the query did not include would blank that section.
  return {
    ...rest,
    ...("project" in document
      ? {
          // The view names the project's label `title`; the column is `name`.
          project: document.project
            ? { ...document.project, title: document.project.name }
            : null,
        }
      : {}),
    ...(signatures ? { signature: signatures[0] ?? null } : {}),
    ...(crewInvoices ? { crewInvoice: crewInvoices[0] ?? null } : {}),
  };
}
