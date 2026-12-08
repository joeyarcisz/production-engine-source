/**
 * The row and the two button styles every "Add ..." sheet is built from
 * (Contacts, Crew, Vendors), kept in a file of their own with no data calls.
 *
 * They started life inside AddContactsDialog. Importing them from there pulled
 * that sheet's POST /api/admin/contacts/upload and POST /api/people into the
 * import graph of every page that borrowed a row, and the section-permissions
 * guard rightly read that as the Crew page calling routes its section cannot
 * reach.
 */

export const sheetActionClasses =
  "inline-flex min-h-9 shrink-0 items-center justify-center rounded-sm border border-card-border px-3 py-1.5 text-[11px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-muted transition-colors hover:border-steel hover:text-steel disabled:cursor-not-allowed disabled:opacity-50";
export const sheetPrimaryClasses =
  "inline-flex min-h-9 shrink-0 items-center justify-center rounded-sm bg-steel px-3 py-1.5 text-[11px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-[#0A0A0A] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50";

export function SourceRow({
  name,
  detail,
  action,
}: {
  name: string;
  detail: React.ReactNode;
  action: React.ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="font-[family-name:var(--font-heading)] text-sm font-semibold uppercase tracking-widest text-white">
          {name}
        </p>
        <p className="mt-1 max-w-md text-[13px] leading-relaxed text-muted">
          {detail}
        </p>
      </div>
      <div className="shrink-0">{action}</div>
    </li>
  );
}
