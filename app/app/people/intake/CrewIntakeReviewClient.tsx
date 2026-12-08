"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { CrewIntakeSubmission } from "@/lib/crew-intake-review";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

/**
 * Review list for unreviewed crew-profile submissions (loop item 6). Each
 * card shows exactly what the crew member entered, links through to the full
 * contact, and has a one-click "Mark reviewed" that clears it from the list
 * and the /app/people banner via POST /api/people/[id]/crew-intake-review.
 */

function dollars(cents: number | null): string | null {
  if (cents == null) return null;
  return `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function field(value: string | null): string {
  const v = value?.trim();
  return v && v.length > 0 ? v : "Not provided";
}

const labelClass =
  "text-[11px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

export default function CrewIntakeReviewClient({
  submissions,
  totalCount,
}: {
  submissions: CrewIntakeSubmission[];
  totalCount?: number;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(submissions);
  const [pending, setPending] = useState<Record<string, boolean>>({});
  // Per-row errors so a failure on one card is attributable and never
  // overwrites another card's error.
  const [errors, setErrors] = useState<Record<string, string>>({});

  function clearRow(id: string) {
    setRows((rs) => rs.filter((r) => r.id !== id));
    setErrors((errs) => {
      const next = { ...errs };
      delete next[id];
      return next;
    });
    // Invalidate the Router Cache so the /app/people banner count refreshes.
    router.refresh();
  }

  async function markReviewed(id: string) {
    setErrors((errs) => {
      const next = { ...errs };
      delete next[id];
      return next;
    });
    setPending((p) => ({ ...p, [id]: true }));
    try {
      const res = await fetch(`/api/people/${id}/crew-intake-review`, {
        method: "POST",
      });
      // 410 (archived) / 404 (gone): the person is no longer actionable from
      // this surface and is already excluded from the banner count, so treat
      // it as resolved and remove the card rather than leaving it stuck.
      if (res.ok || res.status === 410 || res.status === 404) {
        clearRow(id);
        return;
      }
      throw new ApiMessageError(
        await readApiError(
          res,
          "The profile could not be marked reviewed. Try again.",
        ),
      );
    } catch (e) {
      setErrors((errs) => ({
        ...errs,
        [id]: displayErrorMessage(
          e,
          "The profile could not be marked reviewed. Try again.",
        ),
      }));
      setPending((p) => ({ ...p, [id]: false }));
    }
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-sm border border-card-border bg-card px-5 py-8 text-center">
        <p className="text-sm text-muted">No new crew profiles to review.</p>
        <Link
          href="/app/people"
          className="mt-3 inline-block text-xs uppercase tracking-widest text-steel hover:text-white font-[family-name:var(--font-heading)]"
        >
          Back to People
        </Link>
      </div>
    );
  }

  const capped =
    typeof totalCount === "number" && totalCount > submissions.length;

  return (
    <div className="space-y-4">
      {capped ? (
        <p className="text-xs text-muted">
          Showing the {submissions.length} most recent of {totalCount}. Mark
          some reviewed to see the rest.
        </p>
      ) : null}

      <ul role="list" className="space-y-4">
        {rows.map((s) => {
          const day = dollars(s.dayRateCents);
          const kit = dollars(s.kitFeeCents);
          const rowError = errors[s.id];
          return (
            <li
              key={s.id}
              className="rounded-sm border border-card-border bg-card p-5"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold leading-tight">
                    <Link
                      href={`/app/people/${s.id}`}
                      className="text-white hover:text-steel font-[family-name:var(--font-heading)]"
                    >
                      {s.displayName}
                    </Link>
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Submitted{" "}
                    {new Date(s.submittedAt).toLocaleString("en-US", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => markReviewed(s.id)}
                  disabled={pending[s.id]}
                  className="shrink-0 bg-steel text-black px-4 py-2 text-xs uppercase tracking-widest font-bold rounded-sm hover:bg-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer font-[family-name:var(--font-heading)]"
                >
                  {pending[s.id] ? "Marking..." : "Mark reviewed"}
                </button>
              </div>

              {rowError ? (
                <div
                  className="mt-3 border border-red-500/30 bg-red-500/5 text-red-400 px-3 py-2 rounded-sm text-xs"
                  role="alert"
                >
                  {rowError}
                </div>
              ) : null}

              <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                <div>
                  <dt className={labelClass}>Email</dt>
                  <dd className="text-sm text-steel break-all">
                    {field(s.primaryEmail)}
                  </dd>
                </div>
                <div>
                  <dt className={labelClass}>Phone</dt>
                  <dd className="text-sm text-steel">{field(s.phoneMobile)}</dd>
                </div>
                <div>
                  <dt className={labelClass}>Instagram</dt>
                  <dd className="text-sm text-steel">
                    {s.instagramHandle ? `@${s.instagramHandle}` : "Not provided"}
                  </dd>
                </div>
                <div>
                  <dt className={labelClass}>Website</dt>
                  <dd className="text-sm text-steel break-all">
                    {field(s.website)}
                  </dd>
                </div>
                <div>
                  <dt className={labelClass}>Day rate</dt>
                  <dd className="text-sm text-steel">{day ?? "Not provided"}</dd>
                </div>
                <div>
                  <dt className={labelClass}>Kit fee</dt>
                  <dd className="text-sm text-steel">
                    {kit ? `${kit} / day` : "Not provided"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className={labelClass}>Gear notes</dt>
                  <dd className="text-sm text-steel whitespace-pre-wrap">
                    {field(s.gearNotes)}
                  </dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
