"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

/**
 * "Find crew" sourcing surface. Read-only: drives GET /api/people/crew/source
 * and renders the ranked shortlist with the signals that ranked each person.
 * No writes. Names link to the person detail; producer actions (hold / add to
 * project) are a later, separate increment.
 */

type Availability = "available" | "conflict" | "unknown";

interface SourcedCrew {
  id: string;
  personId: string | null;
  name: string;
  role: string;
  headlinePosition: string | null;
  metroArea: string | null;
  canonicalDepartment: string | null;
  priorityTier: string | null;
  dayRate: number | null;
  dayRateLow: number | null;
  dayRateHigh: number | null;
  rating: number | null;
  hasDirectContact: boolean;
  collaborations: number;
  availability: Availability;
  score: number;
  why: string[];
}

type Status = "idle" | "searching" | "done" | "error";

const inputClasses =
  "w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
const labelClasses =
  "block text-[10px] uppercase tracking-widest text-muted mb-1.5 font-[family-name:var(--font-heading)]";

// Whole dollars in this schema. Never divide by 100 (these are not cents).
function rateLabel(c: SourcedCrew): string {
  if (c.dayRate != null) return `$${c.dayRate.toLocaleString()}/day`;
  if (c.dayRateLow != null && c.dayRateHigh != null) {
    return `$${c.dayRateLow.toLocaleString()} - $${c.dayRateHigh.toLocaleString()}/day`;
  }
  if (c.dayRateLow != null) return `$${c.dayRateLow.toLocaleString()}+/day`;
  return "rate not on file";
}

function AvailabilityBadge({ value }: { value: Availability }) {
  if (value === "available") {
    return (
      <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm border-emerald-500/40 text-emerald-400">
        Available
      </span>
    );
  }
  if (value === "conflict") {
    return (
      <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm border-red-500/40 text-red-400">
        Booked
      </span>
    );
  }
  return null;
}

export default function CrewSourceClient() {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [results, setResults] = useState<SourcedCrew[]>([]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("searching");
    setError("");

    const form = e.currentTarget;
    const val = (name: string) =>
      (
        form.elements.namedItem(name) as
          | HTMLInputElement
          | HTMLSelectElement
          | null
      )?.value.trim() ?? "";

    const qs = new URLSearchParams();
    for (const key of [
      "role",
      "department",
      "metro",
      "keyword",
      "minTier",
      "minRating",
      "maxDayRate",
      "availableFrom",
      "availableTo",
    ]) {
      const v = val(key);
      if (v) qs.set(key, v);
    }
    qs.set("limit", "25");

    try {
      const res = await fetch(`/api/people/crew/source?${qs.toString()}`);
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The search failed. Try again."),
        );
      }
      const body = (await res.json()) as { results: SourcedCrew[] };
      setResults(body.results ?? []);
      setStatus("done");
    } catch (err) {
      setError(displayErrorMessage(err, "The search failed. Try again."));
      setStatus("error");
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="border border-card-border bg-card rounded-sm p-4 sm:p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="role" className={labelClasses}>
              Role
            </label>
            <input id="role" name="role" placeholder="Gaffer, DP, Sound..." className={inputClasses} />
          </div>
          <div>
            <label htmlFor="department" className={labelClasses}>
              Department
            </label>
            <input id="department" name="department" placeholder="Lighting, Camera..." className={inputClasses} />
          </div>
          <div>
            <label htmlFor="metro" className={labelClasses}>
              Metro
            </label>
            <input id="metro" name="metro" placeholder="Chicago, Austin..." className={inputClasses} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="keyword" className={labelClasses}>
              Gear / keyword
            </label>
            <input id="keyword" name="keyword" placeholder="M18 kit, drone..." className={inputClasses} />
          </div>
          <div>
            <label htmlFor="maxDayRate" className={labelClasses}>
              Max day rate (USD)
            </label>
            <input
              id="maxDayRate"
              name="maxDayRate"
              inputMode="numeric"
              placeholder="850"
              className={inputClasses}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="minTier" className={labelClasses}>
                Minimum tier
              </label>
              <select id="minTier" name="minTier" defaultValue="" className={inputClasses}>
                <option value="">Any</option>
                <option value="A">A</option>
                <option value="B">B+</option>
                <option value="C">C+</option>
                <option value="D">D+</option>
              </select>
            </div>
            <div>
              <label htmlFor="minRating" className={labelClasses}>
                Min rating
              </label>
              <select id="minRating" name="minRating" defaultValue="" className={inputClasses}>
                <option value="">Any</option>
                <option value="3">3+</option>
                <option value="4">4+</option>
                <option value="5">5</option>
              </select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="availableFrom" className={labelClasses}>
              Available from
            </label>
            <input id="availableFrom" name="availableFrom" type="date" className={inputClasses} />
          </div>
          <div>
            <label htmlFor="availableTo" className={labelClasses}>
              Available to
            </label>
            <input id="availableTo" name="availableTo" type="date" className={inputClasses} />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={status === "searching"}
              className="w-full bg-steel text-black py-2.5 text-sm uppercase tracking-widest font-bold rounded-sm hover:bg-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer font-[family-name:var(--font-heading)]"
            >
              {status === "searching" ? "Searching..." : "Find crew"}
            </button>
          </div>
        </div>
        <p className="text-[11px] text-muted">
          Ranked by who you have worked with, fit, availability, rate, and rating. Set both dates to check availability.
        </p>
      </form>

      {error ? (
        <div
          className="border border-red-500/30 bg-red-500/5 text-red-400 px-4 py-3 rounded-sm text-sm"
          role="alert"
        >
          {error}
        </div>
      ) : null}

      {status === "done" ? (
        results.length === 0 ? (
          <p className="text-muted text-sm">No crew matched. Loosen a filter and try again.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {results.length} {results.length === 1 ? "match" : "matches"}, best fit first
            </p>
            {results.map((c, i) => (
              <div
                key={c.id}
                className="border border-card-border bg-card rounded-sm p-4 hover:border-steel/50 transition-colors"
              >
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-muted text-xs font-[family-name:var(--font-heading)]">
                        {i + 1}
                      </span>
                      {c.personId ? (
                        <Link
                          href={`/app/people/${c.personId}`}
                          className="text-steel hover:text-white text-base font-[family-name:var(--font-heading)] uppercase tracking-wide transition-colors"
                        >
                          {c.name}
                        </Link>
                      ) : (
                        <span className="text-steel text-base font-[family-name:var(--font-heading)] uppercase tracking-wide">
                          {c.name}
                        </span>
                      )}
                      {c.priorityTier ? (
                        <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm border-amber-500/40 text-amber-400">
                          Tier {c.priorityTier}
                        </span>
                      ) : null}
                      <AvailabilityBadge value={c.availability} />
                    </div>
                    <div className="text-chrome text-sm mt-1">
                      {[c.headlinePosition || c.role, c.metroArea, rateLabel(c)]
                        .filter(Boolean)
                        .join("  ·  ")}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {c.rating != null ? (
                      <div className="text-steel text-sm">{c.rating}/5</div>
                    ) : null}
                    {c.collaborations > 0 ? (
                      <div className="text-muted text-[11px]">
                        {c.collaborations} {c.collaborations === 1 ? "project" : "projects"} together
                      </div>
                    ) : null}
                  </div>
                </div>
                {c.why.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {c.why.map((w) => (
                      <span
                        key={w}
                        className="text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm border-card-border text-chrome"
                      >
                        {w}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}
