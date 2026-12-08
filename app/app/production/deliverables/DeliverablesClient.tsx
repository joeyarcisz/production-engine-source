"use client";

import ConnectPrompt from "@/components/integrations/ConnectPrompt";
import { useState, useEffect, useMemo, useCallback } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import DeliverableStatusBadge from "@/components/admin/production/DeliverableStatusBadge";
import DeliverableStatusPipeline from "@/components/admin/production/DeliverableStatusPipeline";
import {
  DELIVERABLE_FORMAT_CONFIG,
  SOCIAL_PLATFORM_CONFIG,
} from "@/lib/cast-types";

/**
 * TWO MODELS, BOTH NAMED ON THE PAGE THAT CLAIMS THEM.
 *
 * `Deliverable` hangs off a Project: the cuts and masters a client is owed,
 * with cuts reviewed in the review room, which the client portal opens. Producers edit
 * them on a project's Media tab.
 *
 * `InfluencerDeliverable` hangs off a ProjectCast: the social posts a creator
 * is contracted to publish, with platforms, go-live dates and metrics.
 * Producers edit them on a project's Cast tab.
 *
 * This page read the second only. A brand-new workspace is seeded with two of
 * the first kind and none of the second, so the page named Deliverables said
 * "No deliverables found." while the seeded project had two. Both kinds are
 * listed now, each under its own heading, and each empty state names the tab
 * its rows come from instead of denying the rows exist.
 */

interface ProjectDeliverableRow {
  id: string;
  title: string;
  description: string | null;
  format: string | null;
  duration: string | null;
  platform: string | null;
  status: string;
  dueDate: string | null;
  deliveredAt: string | null;
  clientVisible: boolean;
  latestVersion: number | null;
  project: { id: string; title: string };
}

interface CreatorDeliverableRow {
  id: string;
  platform: string;
  format: string;
  description: string | null;
  draftDueDate: string | null;
  goLiveDate: string | null;
  status: string;
  postUrl: string | null;
  projectCast: {
    castMember: {
      id: string;
      name: string;
      instagramHandle: string | null;
      influencerTier: string | null;
    };
    project: {
      id: string;
      title: string;
    };
  };
}

/** Project-side statuses (DeliverableStatus). A separate vocabulary from the
 *  creator pipeline, so neither table borrows the other's labels. Paper hexes,
 *  matching the Media tab that owns these rows. */
const PROJECT_STATUS_CONFIG = [
  { value: "NOT_STARTED", label: "Not Started", color: "#4a5560" },
  { value: "IN_PRODUCTION", label: "In Production", color: "#2f6b7a" },
  { value: "IN_EDIT", label: "In Edit", color: "#5b4a6b" },
  { value: "IN_REVIEW", label: "In Review", color: "#8a6228" },
  { value: "REVISION", label: "Revision", color: "#7e2f2f" },
  { value: "APPROVED", label: "Approved", color: "#3b654d" },
  { value: "DELIVERED", label: "Delivered", color: "#3b654d" },
];

/** A due date stops mattering once the cut is approved or out the door. */
const PROJECT_SETTLED_STATUSES = new Set(["APPROVED", "DELIVERED"]);

function ProjectStatusBadge({ status }: { status: string }) {
  const config =
    PROJECT_STATUS_CONFIG.find((s) => s.value === status) ?? PROJECT_STATUS_CONFIG[0];
  return (
    <span
      className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
      style={{ backgroundColor: `${config.color}20`, color: config.color }}
    >
      {config.label}
    </span>
  );
}

function formatDate(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function isOverdue(dateStr: string | null): boolean {
  if (!dateStr) return false;
  return new Date(dateStr) < new Date();
}

const OVERDUE_DRAFT_STATUSES = new Set(["BRIEFED", "CONCEPT_APPROVED"]);
const TERMINAL_STATUSES = new Set(["POSTED", "METRICS_DUE", "METRICS_RECEIVED", "CLOSED"]);

function rowIsOverdue(row: CreatorDeliverableRow): boolean {
  if (row.draftDueDate && isOverdue(row.draftDueDate) && OVERDUE_DRAFT_STATUSES.has(row.status)) {
    return true;
  }
  if (row.goLiveDate && isOverdue(row.goLiveDate) && !TERMINAL_STATUSES.has(row.status)) {
    return true;
  }
  return false;
}

function formatLabel(config: readonly { value: string; label: string }[], value: string): string {
  return config.find((c) => c.value === value)?.label ?? value;
}

const headerCellClasses =
  "text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3";

function SectionHeading({
  title,
  count,
  source,
}: {
  title: string;
  count: number;
  source: ReactNode;
}) {
  return (
    <div className="dashboard-card-header flex-col items-start gap-1">
      <div className="flex items-center gap-3">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {title}
        </h2>
        <span className="text-[10px] px-2 py-0.5 bg-card-border/50 text-muted rounded-full">
          {count}
        </span>
      </div>
      <p className="text-muted text-xs leading-relaxed">{source}</p>
    </div>
  );
}

/**
 * The container: one fetch, three outcomes (loading, failed, loaded).
 *
 * A failed load is not an empty workspace. The old body caught the throw,
 * discarded it, and left the table empty on purpose, so a 500 and a brand-new
 * workspace rendered the same sentence and the producer had no way to tell
 * them apart. `loadError` holds the reason and the view says which happened.
 */
export default function DeliverablesClient() {
  const [projectDeliverables, setProjectDeliverables] = useState<ProjectDeliverableRow[]>([]);
  const [creatorDeliverables, setCreatorDeliverables] = useState<CreatorDeliverableRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  /** Bumped by Retry. The fetch stays declared inside the effect so no state
   *  is set synchronously in the effect body, and re-running the effect is the
   *  retry. */
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/production/deliverables/all");
        if (cancelled) return;
        if (!res.ok) {
          setLoadError(`The server answered ${res.status}.`);
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        setLoadError(null);
        setProjectDeliverables(
          Array.isArray(data?.projectDeliverables) ? data.projectDeliverables : [],
        );
        setCreatorDeliverables(
          Array.isArray(data?.creatorDeliverables) ? data.creatorDeliverables : [],
        );
      } catch {
        if (!cancelled) setLoadError("The request did not reach the server.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  /** Retry shows the spinner and clears the last reason before asking again,
   *  so the click visibly does something. */
  const retry = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    setReloadToken((n) => n + 1);
  }, []);

  return (
    <DeliverablesWorkspaceView
      loading={loading}
      loadError={loadError}
      projectDeliverables={projectDeliverables}
      creatorDeliverables={creatorDeliverables}
      onRetry={retry}
    />
  );
}

/**
 * The whole page as a pure function of what was loaded. Split out so a test
 * can render the failed state, the empty state and the loaded state without a
 * DOM: those three are the states this page kept confusing for each other.
 */
export function DeliverablesWorkspaceView({
  loading,
  loadError,
  projectDeliverables,
  creatorDeliverables,
  onRetry,
}: {
  loading: boolean;
  loadError: string | null;
  projectDeliverables: ProjectDeliverableRow[];
  creatorDeliverables: CreatorDeliverableRow[];
  onRetry: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [influencerFilter, setInfluencerFilter] = useState<string>("all");
  const [platformFilter, setPlatformFilter] = useState<string>("all");

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const d of creatorDeliverables) {
      counts[d.status] = (counts[d.status] ?? 0) + 1;
    }
    return counts;
  }, [creatorDeliverables]);

  /** Projects owning a deliverable of either kind. The one dimension both
   *  tables share, so its filter sits above them rather than inside one. */
  const uniqueProjects = useMemo(() => {
    const seen = new Map<string, string>();
    for (const d of projectDeliverables) {
      if (!seen.has(d.project.id)) seen.set(d.project.id, d.project.title);
    }
    for (const d of creatorDeliverables) {
      const p = d.projectCast.project;
      if (!seen.has(p.id)) seen.set(p.id, p.title);
    }
    return Array.from(seen.entries()).map(([id, title]) => ({ id, title }));
  }, [projectDeliverables, creatorDeliverables]);

  const uniqueInfluencers = useMemo(() => {
    const seen = new Map<string, string>();
    for (const d of creatorDeliverables) {
      const c = d.projectCast.castMember;
      if (!seen.has(c.id)) seen.set(c.id, c.name);
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [creatorDeliverables]);

  const filteredProject = useMemo(() => {
    if (projectFilter === "all") return projectDeliverables;
    return projectDeliverables.filter((d) => d.project.id === projectFilter);
  }, [projectDeliverables, projectFilter]);

  const filteredCreator = useMemo(() => {
    let results = creatorDeliverables;

    if (statusFilter !== null) {
      results = results.filter((d) => d.status === statusFilter);
    }
    if (projectFilter !== "all") {
      results = results.filter((d) => d.projectCast.project.id === projectFilter);
    }
    if (influencerFilter !== "all") {
      results = results.filter((d) => d.projectCast.castMember.id === influencerFilter);
    }
    if (platformFilter !== "all") {
      results = results.filter((d) => d.platform === platformFilter);
    }

    return results;
  }, [creatorDeliverables, statusFilter, projectFilter, influencerFilter, platformFilter]);

  const selectClasses =
    "bg-black/60 border border-card-border text-white text-sm px-4 py-2.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  const meta = loading
    ? null
    : loadError
      ? "not loaded"
      : `${filteredProject.length} project, ${filteredCreator.length} creator`;

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Deliverables"
        meta={meta}
        summary={
          <>
            Two ledgers, across every project. Project deliverables are the cuts
            and masters a client is owed. Creator deliverables are the posts a
            cast member is contracted to publish. To work inside one project,
            open it from{" "}
            <Link href="/app/production/projects" className="text-steel hover:underline">
              Projects
            </Link>
            .
          </>
        }
      />

      <ConnectPrompt provider="frameio" />
      <ConnectPrompt provider="vimeo" />

      {loadError ? (
        <div className="dashboard-card" role="alert">
          <div className="dashboard-card-body space-y-3">
            <p className="text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
              Deliverables did not load
            </p>
            <p className="text-muted text-sm leading-relaxed">
              {loadError} Nothing was changed. This is a failed request, not an
              empty workspace: what you own is unknown right now, not zero.
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="border border-card-border text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-4 py-2 hover:border-steel transition-colors"
            >
              Try again
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Shared filter: the one dimension both tables have in common. */}
          {!loading && uniqueProjects.length > 0 && (
            <div className="flex flex-col sm:flex-row gap-3">
              <select
                aria-label="Filter by project"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className={`${selectClasses} flex-1`}
              >
                <option value="all">All Projects</option>
                {uniqueProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="dashboard-card">
            <SectionHeading
              title="Project Deliverables"
              count={filteredProject.length}
              source="Cuts and masters owed on a project. Add or edit them on a project's Media tab."
            />
            <div className="dashboard-card-body p-0">
              {loading ? (
                <div className="p-8 text-center">
                  <p className="text-muted text-sm">Loading...</p>
                </div>
              ) : filteredProject.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-muted text-sm">
                    No project deliverables. Open a project and add them on its
                    Media tab.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-card-border">
                        <th scope="col" className={headerCellClasses}>
                          Deliverable
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden md:table-cell`}>
                          Project
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden lg:table-cell`}>
                          Format
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden sm:table-cell`}>
                          Due
                        </th>
                        <th scope="col" className={headerCellClasses}>
                          Status
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden xl:table-cell`}>
                          Review
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredProject.map((d) => {
                        const overdue =
                          isOverdue(d.dueDate) && !PROJECT_SETTLED_STATUSES.has(d.status);

                        return (
                          <tr
                            key={d.id}
                            className={`border-b border-card-border/50 hover:bg-white/[0.02] transition-colors ${
                              overdue ? "border-l-2 border-red-500" : ""
                            }`}
                          >
                            <td className="px-4 py-3">
                              <div className="flex flex-col">
                                <Link
                                  href={`/app/production/projects/${d.project.id}?tab=media`}
                                  className="text-white text-sm hover:text-steel transition-colors"
                                >
                                  {d.title}
                                </Link>
                                {d.description && (
                                  <span className="text-muted text-[11px]">{d.description}</span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 hidden md:table-cell">
                              <span className="text-chrome text-sm">{d.project.title}</span>
                            </td>
                            <td className="px-4 py-3 hidden lg:table-cell">
                              <span className="text-chrome text-sm">
                                {[d.format, d.duration].filter(Boolean).join(" / ")}
                              </span>
                            </td>
                            <td className="px-4 py-3 hidden sm:table-cell">
                              <span
                                className={`text-sm ${overdue ? "text-red-400" : "text-muted"}`}
                              >
                                {formatDate(d.dueDate)}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <ProjectStatusBadge status={d.status} />
                            </td>
                            <td className="px-4 py-3 hidden xl:table-cell">
                              <span className="text-muted text-sm">
                                {d.latestVersion !== null ? `v${d.latestVersion}` : ""}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="dashboard-card">
            <SectionHeading
              title="Creator Deliverables"
              count={filteredCreator.length}
              source="Social posts a cast member or influencer is contracted to publish. Add or edit them on a project's Cast tab."
            />
            <div className="dashboard-card-body space-y-3">
              {!loading && creatorDeliverables.length > 0 && (
                <>
                  <DeliverableStatusPipeline
                    counts={statusCounts}
                    activeFilter={statusFilter}
                    onFilter={setStatusFilter}
                  />
                  <div className="flex flex-col sm:flex-row gap-3">
                    <select
                      aria-label="Filter by influencer"
                      value={influencerFilter}
                      onChange={(e) => setInfluencerFilter(e.target.value)}
                      className={`${selectClasses} flex-1`}
                    >
                      <option value="all">All Influencers</option>
                      {uniqueInfluencers.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter by platform"
                      value={platformFilter}
                      onChange={(e) => setPlatformFilter(e.target.value)}
                      className={`${selectClasses} sm:w-48`}
                    >
                      <option value="all">All Platforms</option>
                      {SOCIAL_PLATFORM_CONFIG.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {loading ? (
                <p className="text-muted text-sm py-4 text-center">Loading...</p>
              ) : filteredCreator.length === 0 ? (
                <p className="text-muted text-sm py-4 text-center">
                  No creator deliverables. These come from cast members booked on
                  a project, on its Cast tab.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-card-border">
                        <th scope="col" className={headerCellClasses}>
                          Influencer
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden md:table-cell`}>
                          Project
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden sm:table-cell`}>
                          Platform / Format
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden lg:table-cell`}>
                          Description
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden lg:table-cell`}>
                          Draft Due
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden sm:table-cell`}>
                          Go-Live
                        </th>
                        <th scope="col" className={headerCellClasses}>
                          Status
                        </th>
                        <th scope="col" className={`${headerCellClasses} hidden xl:table-cell`}>
                          Post URL
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCreator.map((d) => {
                        const overdue = rowIsOverdue(d);
                        const draftOverdue =
                          d.draftDueDate &&
                          isOverdue(d.draftDueDate) &&
                          OVERDUE_DRAFT_STATUSES.has(d.status);
                        const goLiveOverdue =
                          d.goLiveDate &&
                          isOverdue(d.goLiveDate) &&
                          !TERMINAL_STATUSES.has(d.status);
                        const cast = d.projectCast.castMember;
                        const project = d.projectCast.project;

                        return (
                          <tr
                            key={d.id}
                            className={`border-b border-card-border/50 hover:bg-white/[0.02] transition-colors ${
                              overdue ? "border-l-2 border-red-500" : ""
                            }`}
                          >
                            <td className="px-4 py-3">
                              <div className="flex flex-col">
                                <span className="text-white text-sm">{cast.name}</span>
                                {cast.instagramHandle && (
                                  <span className="text-muted text-[11px]">
                                    @{cast.instagramHandle}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 hidden md:table-cell">
                              <span className="text-chrome text-sm">{project.title}</span>
                            </td>
                            <td className="px-4 py-3 hidden sm:table-cell">
                              <span className="text-chrome text-sm">
                                {formatLabel(DELIVERABLE_FORMAT_CONFIG, d.format)}
                              </span>
                            </td>
                            <td className="px-4 py-3 hidden lg:table-cell">
                              <span className="text-muted text-sm">{d.description || ""}</span>
                            </td>
                            <td className="px-4 py-3 hidden lg:table-cell">
                              <span
                                className={`text-sm ${draftOverdue ? "text-red-400" : "text-muted"}`}
                              >
                                {formatDate(d.draftDueDate)}
                              </span>
                            </td>
                            <td className="px-4 py-3 hidden sm:table-cell">
                              <span
                                className={`text-sm ${goLiveOverdue ? "text-red-400" : "text-muted"}`}
                              >
                                {formatDate(d.goLiveDate)}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <DeliverableStatusBadge status={d.status} />
                            </td>
                            <td className="px-4 py-3 hidden xl:table-cell">
                              {d.postUrl ? (
                                <a
                                  href={d.postUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-steel hover:text-white text-xs transition-colors truncate block max-w-[160px]"
                                >
                                  {d.postUrl}
                                </a>
                              ) : (
                                <span className="text-muted text-sm"></span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </AdminPaperPage>
  );
}
