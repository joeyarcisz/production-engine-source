"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { CALL_SHEET_STATUSES } from "@/lib/production-types";
import type { CallSheetStatus } from "@/lib/production-types";
import { formatTime } from "@/lib/printable-helpers";
import { useJevSearch } from "@/lib/search/use-jev-search";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

interface TalentCallSheetRow {
  id: string;
  projectId: string;
  project: { id: string; title: string };
  shootDate: string;
  generalCallTime: string;
  wrapTime: string | null;
  locationName: string | null;
  status: CallSheetStatus;
  _count: { talentCalls: number };
}

function StatusBadge({ status }: { status: CallSheetStatus }) {
  const config = CALL_SHEET_STATUSES.find((s) => s.value === status);
  const color = config?.color ?? "#707070";
  const label = config?.label ?? status;

  return (
    <span
      className="inline-flex items-center px-2.5 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
      style={{ backgroundColor: `${color}20`, color }}
    >
      {label}
    </span>
  );
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default function TalentCallSheetsClient() {
  const [callSheets, setCallSheets] = useState<TalentCallSheetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  // A failed load here used to leave the table empty and render the same
  // "No talent call sheets found." line as a genuinely empty workspace. The
  // non-ok branch was silent too: only the throw reached the catch, so a 500
  // fell straight through `if (res.ok)` and reported nothing at all.
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/production/talent-callsheets");
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Talent call sheets could not be loaded."),
        );
      }
      setCallSheets(await res.json());
    } catch (error) {
      setLoadError(loadFailureMessage(error, "talent call sheets"));
    } finally {
      setLoading(false);
    }
  }, []);

  // Deferred one microtask, not called straight from the effect body.
  // react-hooks/set-state-in-effect resolves a zero-dependency useCallback and
  // inlines it, so a plain `void load()` reads as a synchronous setState inside
  // the effect and fails `npm run lint`. Handing `load` to a promise callback
  // is the shape the rule sanctions, and it is not only a lint move: the mount
  // render finishes before any of this state lands.
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const statusFiltered = useMemo(
    () => statusFilter === "all"
      ? callSheets
      : callSheets.filter((cs) => cs.status === statusFilter),
    [callSheets, statusFilter],
  );
  const searchResults = useJevSearch(
    search,
    statusFiltered.map((cs) => ({
      id: cs.id,
      title: cs.project.title,
      description: cs.locationName ?? undefined,
    })),
  );
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return searchResults.filter(
      statusFiltered,
      (cs) => cs.id,
      (cs) =>
        !search.trim() ||
        cs.project.title.toLowerCase().includes(q) ||
        Boolean(cs.locationName?.toLowerCase().includes(q)),
    );
  }, [search, searchResults, statusFiltered]);

  const inputClasses =
    "bg-black/60 border border-card-border text-white text-sm px-4 py-2.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const selectClasses =
    "bg-black/60 border border-card-border text-white text-sm px-4 py-2.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Talent Call Sheets"
        meta={!loading && !loadError ? `${filtered.length} total` : null}
        summary={
          <>
            All projects view. To work within a single project, open it from{" "}
            <Link href="/app/production/projects" className="text-steel hover:underline">
              Projects
            </Link>
            .
          </>
        }
      />

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <input aria-label="Search by project or location..."
          type="text"
          placeholder="Search by project or location..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${inputClasses} flex-1`}
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={`${selectClasses} sm:w-48`}
        >
          <option value="all">All Statuses</option>
          {CALL_SHEET_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="dashboard-card">
        <div className="dashboard-card-body p-0">
          {loading ? (
            <div className="p-8 text-center">
              <p className="text-muted text-sm">Loading talent call sheets</p>
            </div>
          ) : loadError ? (
            <LoadFailureNotice
              what="talent call sheets"
              detail={loadError}
              onRetry={() => void load()}
              className="m-4"
            />
          ) : filtered.length === 0 ? (
            // A search that matched nothing and a workspace that has never
            // built a talent call sheet used to read identically. Only the
            // second reader needs telling where these come from.
            //
            // The title below is pinned: tests/e2e/failure-honesty.spec.ts
            // asserts on this exact copy to prove a failed load renders
            // differently from a genuinely empty list. Keep the words, and
            // change the spec first if they ever have to move.
            callSheets.length > 0 ? (
              <div className="p-8 text-center">
                <p className="text-muted text-sm">
                  No talent call sheets match this search.
                </p>
              </div>
            ) : (
              <div className="p-8">
                <EmptyState
                  title="No talent call sheets found."
                  detail="A talent call sheet is the cast-facing half of a shoot day: their call time, wardrobe, the location, and who to ring, without the crew detail. They are built on a project, under Talent Call Sheets on the shoot day you are casting, and every one across your projects collects here."
                  action={{
                    label: "Projects",
                    href: "/app/production/projects",
                  }}
                />
              </div>
            )
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-card-border">
                    <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3">
                      Shoot Date
                    </th>
                    <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3">
                      Project
                    </th>
                    <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden md:table-cell">
                      Location
                    </th>
                    <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell">
                      Call Time
                    </th>
                    <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell">
                      Wrap Time
                    </th>
                    <th scope="col" className="text-center text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden lg:table-cell">
                      Talent
                    </th>
                    <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((cs) => (
                    <tr
                      key={cs.id}
                      className="border-b border-card-border/50 hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <Link
                          href={`/app/production/talent-callsheets/${cs.id}`}
                          className="text-white text-sm hover:text-steel transition-colors"
                        >
                          {formatDate(cs.shootDate)}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-chrome text-sm">
                          {cs.project.title}
                        </span>
                        <ExampleRecordTag recordId={cs.id} />
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        <span className="text-muted text-sm">
                          {cs.locationName || ""}
                        </span>
                      </td>
                      <td className="px-4 py-3 hidden sm:table-cell">
                        <span className="text-muted text-sm">
                          {formatTime(cs.generalCallTime)}
                        </span>
                      </td>
                      <td className="px-4 py-3 hidden sm:table-cell">
                        <span className="text-muted text-sm">
                          {formatTime(cs.wrapTime) || ""}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center hidden lg:table-cell">
                        <span className="text-muted text-sm">
                          {cs._count.talentCalls}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={cs.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AdminPaperPage>
  );
}
