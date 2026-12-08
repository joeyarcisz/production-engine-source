/**
 * Project history for clients. Locked totals per project; in Phase 2b
 * the locked total + paid columns show $0 because the ledger surfaces
 * are not yet populated.
 */
import Link from "next/link";
import { formatCents } from "@/lib/people/detail-loader";
import type { ProjectHistoryEntry } from "@/lib/people/detail-loader";
import { PROJECT_STATUSES } from "@/lib/production-types";
import CollapsedSectionStrip from "./CollapsedSectionStrip";

export default function ProjectHistorySection({
  history,
}: {
  history: ProjectHistoryEntry[];
}) {
  if (history.length === 0) {
    return (
      <CollapsedSectionStrip title="Project history" emptyIndicator="no projects">
        <p>
          No projects linked to this client yet. A row appears here once a
          project names this client, and the booked total and paid columns fill
          from that project&apos;s own budget lock and payment records.
        </p>
      </CollapsedSectionStrip>
    );
  }

  return (
    <section className="rounded border border-card-border bg-card overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-card-border">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Project history
        </h2>
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Booked totals only
        </span>
      </header>

      <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-card-border">
              <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Project
              </th>
              <th scope="col"
                style={{ width: 80 }}
                className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Year
              </th>
              <th scope="col"
                style={{ width: 160 }}
                className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Stage
              </th>
              <th scope="col"
                style={{ width: 130 }}
                className="text-right px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Booked total
              </th>
              <th scope="col"
                style={{ width: 130 }}
                className="text-right px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Paid
              </th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr
                key={h.projectId}
                className="border-b border-card-border last:border-b-0 hover:bg-graphite/50 transition-colors"
              >
                <td className="px-4 py-3">
                  <Link
                    href={`/app/production/projects/${h.projectId}`}
                    className="text-steel hover:text-white transition-colors"
                  >
                    {h.projectTitle}
                  </Link>
                  {h.proposalHref ? (
                    <Link
                      href={h.proposalHref}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-3 text-[10px] uppercase tracking-widest text-red-300 hover:text-white font-[family-name:var(--font-heading)] transition-colors"
                    >
                      Proposal
                    </Link>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-chrome text-xs">{h.year}</td>
                <td className="px-4 py-3">
                  <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm border-card-border text-chrome font-[family-name:var(--font-heading)]">
                    {/* Stored lifecycle values are lowercase and
                        underscored, and the badge is CSS-uppercased, so
                        printing the raw value put PRE_PRODUCTION on the
                        page instead of the phase name. */}
                    {PROJECT_STATUSES.find((s) => s.value === h.status)?.label ??
                      h.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-white">
                  {h.lockedTotalCents === 0
                    ? "·"
                    : formatCents(h.lockedTotalCents)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-muted text-xs">
                  {h.paidCents === 0 ? "·" : formatCents(h.paidCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
    </section>
  );
}
