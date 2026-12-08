"use client";

/**
 * Revoke-only client links on a closed job's Book cover.
 *
 * A closed job issues no new link: every share route refuses POST with a 409
 * (lib/wrap-access.ts), so the cover drops Share / Send. A link made before the
 * close can still be out there, though, and each one needs a way back:
 *
 *   the Book     its public page 404s while the job is closed, but the token is
 *                never cleared, so reopening the job serves the old link again
 *   the budget   the same, and the Budget tab that holds ShareBudgetPanel 404s
 *                a closed job
 *   a plan       the same, and Cinematography AI is off a closed job's menu
 *
 * So the closed cover lists each link the job still holds with a Revoke and
 * nothing else: no create, no expiry. Every DELETE here stays open on a closed
 * job by design, because cutting a client off after close is the safety action.
 */

import { useState } from "react";

/** Which client links a job still holds. Presence only, read on the server. */
export interface ClosedJobClientLinks {
  /** Project.shareToken, the Book's public link. */
  book: boolean;
  /** ProjectBudget.shareToken, the budget's public link. */
  budget: boolean;
  /** Cinematography plans with a link that was never revoked. */
  cinematographyPlans: Array<{ id: string; title: string }>;
}

interface LinkRow {
  key: string;
  label: string;
  path: string;
}

/**
 * ShareBookPanel's sentence, because it is the same action. The producer is
 * about to stop thinking about this link, so a refusal has to say it is still
 * reachable, not that something went wrong.
 */
export const REVOKE_FAILED =
  "The link was not revoked and is still live. Anyone holding the URL can still open it.";

export function closedJobLinkRows(
  projectId: string,
  links: ClosedJobClientLinks,
): LinkRow[] {
  const base = `/api/production/projects/${projectId}`;
  const rows: LinkRow[] = [];
  if (links.book) {
    rows.push({ key: "book", label: "Production Book", path: `${base}/book/share` });
  }
  if (links.budget) {
    rows.push({ key: "budget", label: "Budget", path: `${base}/budget/share` });
  }
  for (const plan of links.cinematographyPlans) {
    rows.push({
      key: `plan:${plan.id}`,
      label: `Cinematography Plan: ${plan.title}`,
      path: `${base}/cinematography/plans/${plan.id}/share`,
    });
  }
  return rows;
}

/** DELETE one link. Null when it was revoked, else the sentence to show. */
export async function revokeClientLink(
  path: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const res = await fetchImpl(path, { method: "DELETE" });
    return res.ok ? null : REVOKE_FAILED;
  } catch {
    return REVOKE_FAILED;
  }
}

export default function ClosedJobLinkRevokes({
  projectId,
  links,
}: {
  projectId: string;
  links: ClosedJobClientLinks;
}) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [revoked, setRevoked] = useState<string[]>([]);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);

  const rows = closedJobLinkRows(projectId, links);
  if (rows.length === 0) return null;

  const revoke = async (row: LinkRow) => {
    if (
      !confirm(
        "Revoke this link? Anyone holding it loses access for good, even if the job is reopened.",
      )
    ) {
      return;
    }
    setBusyKey(row.key);
    setFailure(null);
    const message = await revokeClientLink(row.path);
    if (message) setFailure({ key: row.key, message });
    else setRevoked((keys) => [...keys, row.key]);
    setBusyKey(null);
  };

  return (
    <section
      aria-label="Client links"
      className="w-full border border-card-border px-3.5 py-3 lg:w-[300px]"
    >
      <h3 className="font-[family-name:var(--font-heading)] text-[10px] font-semibold uppercase tracking-[0.22em] text-muted">
        Client links
      </h3>
      <ul className="mt-1 divide-y divide-card-border">
        {rows.map((row) => (
          <li key={row.key} className="py-2">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 text-xs leading-5 text-chrome [overflow-wrap:anywhere]">
                {row.label}
              </span>
              {revoked.includes(row.key) ? (
                <span className="shrink-0 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-muted">
                  Revoked
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void revoke(row)}
                  disabled={busyKey !== null}
                  className="shrink-0 border border-red-900/60 px-2.5 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-red-400 transition-colors hover:bg-red-900/30 disabled:opacity-50"
                >
                  {busyKey === row.key ? "Revoking…" : "Revoke"}
                </button>
              )}
            </div>
            {failure?.key === row.key ? (
              <p
                role="alert"
                className="mt-2 border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-xs leading-relaxed text-red-300"
              >
                {failure.message}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
