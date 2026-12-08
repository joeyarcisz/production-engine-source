"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { CALL_SHEET_STATUSES } from "@/lib/production-types";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import type { CallSheetStatus } from "@/lib/production-types";
import { formatTime } from "@/lib/printable-helpers";
import { useJevSearch } from "@/lib/search/use-jev-search";

interface CallSheetRow {
  id: string;
  projectId: string;
  project: { id: string; title: string };
  shootDate: string;
  callTime: string;
  wrapTime: string | null;
  locationName: string | null;
  status: CallSheetStatus;
  _count: { crewCalls: number };
}

interface CallSheetsPageClientProps {
  callSheets: CallSheetRow[];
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

export default function CallSheetsPageClient({
  callSheets,
}: CallSheetsPageClientProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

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
        title="Call Sheets"
        meta={`${filtered.length} total`}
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
          {filtered.length === 0 ? (
            // Same line for "your search matched nothing" and "you have never
            // built one" told neither reader anything. Split them.
            callSheets.length > 0 ? (
              <div className="p-8 text-center">
                <p className="text-muted text-sm">
                  No call sheets match this search.
                </p>
              </div>
            ) : (
              <div className="p-8">
                <EmptyState
                  title="No call sheets yet."
                  detail="A call sheet is one shoot day on paper: general call, location, weather, the hospital, and every crew call time on it. It is built on the project whose day it is, under Call Sheets, and each one lands here so you can see every shoot day across your projects in date order."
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
                      Crew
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
                          href={`/app/production/projects/${cs.projectId}/callsheets/${cs.id}`}
                          className="text-white text-sm hover:text-steel transition-colors"
                        >
                          {formatDate(cs.shootDate)}
                        </Link>
                        <ExampleRecordTag recordId={cs.id} />
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-chrome text-sm">
                          {cs.project.title}
                        </span>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        <span className="text-muted text-sm">
                          {cs.locationName || ""}
                        </span>
                      </td>
                      <td className="px-4 py-3 hidden sm:table-cell">
                        <span className="text-muted text-sm">{formatTime(cs.callTime)}</span>
                      </td>
                      <td className="px-4 py-3 hidden sm:table-cell">
                        <span className="text-muted text-sm">
                          {formatTime(cs.wrapTime) || ""}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center hidden lg:table-cell">
                        <span className="text-muted text-sm">
                          {cs._count.crewCalls}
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
