import Link from "next/link";
import type { ClientInvoiceDisplayStatus } from "@/lib/invoice-display";
import InvoiceStatusTag from "./InvoiceStatusTag";
import { formatInvoiceCents } from "@/lib/invoice-display";
import {
  EXAMPLE_ROW_LABEL,
  isSyntheticMoneyProject,
} from "@/lib/example-project";

export interface InvoiceRow {
  id: string;
  number: string;
  projectId: string;
  projectName?: string;
  projectIsExample?: boolean;
  contactName?: string;
  status: ClientInvoiceDisplayStatus;
  totalCents: number;
  receivedCents: number;
  balanceCents: number;
  currency: string;
  dueAt: Date | null;
  qbDrift?: { qbTotalCents: number | null } | null;
}

/**
 * `emptyLabel` is the whole empty state on /app/financials/invoices, which is a
 * cross-project roll-up: an invoice is raised on a project, never here. The
 * default said only that none existed, so a producer reading the empty page had
 * no way to learn where the row comes from. It renders inside a table cell, so
 * the fix is a teaching sentence in place rather than the EmptyState component.
 */
export default function InvoicesTable({
  rows,
  showProject = true,
  emptyLabel = "No invoices yet. An invoice is raised on a project, under Invoicing, and lands in this roll-up once it exists.",
  timeZone = "UTC",
}: {
  rows: InvoiceRow[];
  showProject?: boolean;
  emptyLabel?: string;
  timeZone?: string;
}) {
  const colSpan = showProject ? 6 : 5;
  return (
    <div className="border border-card-border overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-card-border">
            <th className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Invoice
            </th>
            {showProject ? (
              <th className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Project
              </th>
            ) : null}
            <th className="text-right px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Total
            </th>
            <th className="text-right px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Balance
            </th>
            <th className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Status
            </th>
            <th className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Due
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={colSpan}
                className="px-4 py-10 text-center text-muted text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]"
              >
                {emptyLabel}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr
                key={row.id}
                className="border-b border-card-border hover:bg-card-border/30 transition-colors"
              >
                <td className="px-4 py-3">
                  <Link
                    href={`/app/production/projects/${row.projectId}/invoicing/${row.id}`}
                    className="text-steel hover:text-white transition-colors"
                  >
                    {row.number ?? "Untitled invoice"}
                  </Link>
                  {isSyntheticMoneyProject({
                    id: row.projectId,
                    isExample: row.projectIsExample,
                  }) ? (
                    <span className="ml-2 align-middle border border-card-border px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-muted">
                      {EXAMPLE_ROW_LABEL}
                    </span>
                  ) : null}
                  {row.contactName ? (
                    <p className="mt-0.5 text-[11px] text-muted truncate max-w-xs">
                      {row.contactName}
                    </p>
                  ) : null}
                </td>
                {showProject ? (
                  <td className="px-4 py-3 text-chrome">
                    {row.projectName ? (
                      <Link
                        href={`/app/production/projects/${row.projectId}/invoicing`}
                        className="text-chrome hover:text-white transition-colors"
                      >
                        {row.projectName}
                      </Link>
                    ) : (
                      <span className="text-muted">No project</span>
                    )}
                  </td>
                ) : null}
                <td className="px-4 py-3 text-right tabular-nums text-steel">
                  {formatInvoiceCents(row.totalCents, row.currency)}
                  {row.qbDrift ? (
                    <span className="mt-0.5 block text-[11px] text-muted">
                      {row.qbDrift.qbTotalCents !== null
                        ? `QB ${formatInvoiceCents(row.qbDrift.qbTotalCents, row.currency)}`
                        : "QB lines differ"}
                      {" · "}
                      <Link
                        href="/app/financials/qb-reconcile"
                        className="underline decoration-dotted underline-offset-2 hover:text-steel"
                      >
                        reconcile
                      </Link>
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-steel">
                  {formatInvoiceCents(row.balanceCents, row.currency)}
                  {row.receivedCents > 0 ? (
                    <span className="mt-0.5 block text-[10px] text-muted">
                      {formatInvoiceCents(row.receivedCents, row.currency)} received
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3">
                  <InvoiceStatusTag status={row.status} />
                </td>
                <td className="px-4 py-3 text-muted text-xs">
                  {row.dueAt
                    ? row.dueAt.toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        timeZone,
                      })
                    : "-"}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
