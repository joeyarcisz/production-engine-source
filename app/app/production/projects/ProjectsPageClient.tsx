"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */


import { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatAdminDate, relativeTime } from "@/lib/dates";
import {
  PROJECT_STATUSES,
  PROJECT_TYPE_LABELS,
} from "@/lib/production-types";
import type { ProjectSummary, ProjectStatus } from "@/lib/production-types";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import AddProjectButton from "@/components/admin/production/AddProjectButton";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { useJevSearch } from "@/lib/search/use-jev-search";

/**
 * Status was painted from PROJECT_STATUSES' hex through an inline style, which
 * is the one thing the paper theme's attribute selectors cannot reach. The dark
 * shell's electric blue arrived unchanged on cream, where it was the only
 * saturated colour on the screen and was spent on the least decision-relevant
 * column in the table. A class per state lets each surface name its own value;
 * see the status-chip block in globals.css.
 */
function StatusBadge({ status }: { status: ProjectStatus }) {
  const config = PROJECT_STATUSES.find((s) => s.value === status);
  const label = config?.label ?? status;

  return <span className={`status-chip status-chip--${status}`}>{label}</span>;
}

function StatusSelect({
  status,
  disabled,
  onChange,
}: {
  status: ProjectStatus;
  disabled?: boolean;
  onChange: (status: ProjectStatus) => void;
}) {
  return (
    <span className="status-chip-select">
    <select
      aria-label="Change project status"
      value={status}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as ProjectStatus)}
      className={`status-chip status-chip--${status} max-w-[12rem] focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 disabled:opacity-50 disabled:cursor-wait`}
    >
      {PROJECT_STATUSES.map((projectStatus) => (
        <option key={projectStatus.value} value={projectStatus.value}>
          {projectStatus.label}
        </option>
      ))}
    </select>
    </span>
  );
}

function ArchiveIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
      <path d="M3.75 7.5h16.5m-15 0v11.25A2.25 2.25 0 007.5 21h9a2.25 2.25 0 002.25-2.25V7.5m-12 0l.72-2.16A2.25 2.25 0 019.6 3.75h4.8a2.25 2.25 0 012.13 1.59l.72 2.16M9 12.75h6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
      <path d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RestoreIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden="true">
      <path d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * A shoot that runs Tuesday to Wednesday printed as
 * "Aug 18, 2026: Aug 19, 2026", which wrapped to two lines in a narrow column
 * and said the year twice with a colon standing in for the range. Elide what
 * both ends share.
 */
function formatDateRange(start: string | null, end: string | null) {
  const from = start ? formatAdminDate(start) : "";
  const to = end ? formatAdminDate(end) : "";
  if (!from) return to;
  if (!to || to === from) return from;

  const parts = /^(\w+) (\d+), (\d{4})$/;
  const a = from.match(parts);
  const b = to.match(parts);
  if (!a || !b || a[3] !== b[3]) return `${from} – ${to}`;
  return a[1] === b[1]
    ? `${a[1]} ${a[2]} – ${b[2]}, ${b[3]}`
    : `${a[1]} ${a[2]} – ${b[1]} ${b[2]}, ${b[3]}`;
}

function formatBudget(low: number | null, high: number | null) {
  if (!low && !high) return "";
  if (low && high) return `$${low.toLocaleString()} – $${high.toLocaleString()}`;
  if (low) return `$${low.toLocaleString()}+`;
  return `Up to $${high!.toLocaleString()}`;
}

/** Closed through Wrap's Close project, which stamps deletedAt with closedAt. */
function isClosedJob(project: ProjectSummary): boolean {
  return project.deletedAt !== null && project.phase === "closed";
}

interface ProjectsPageClientProps {
  projects: ProjectSummary[];
  pickPrompt?: string | null;
}

type DialogMode =
  | { kind: "none" }
  | { kind: "soft"; project: ProjectSummary }
  | { kind: "permanent"; project: ProjectSummary };

export default function ProjectsPageClient({
  projects,
  pickPrompt = null,
}: ProjectsPageClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [localProjects, setLocalProjects] = useState<ProjectSummary[]>(projects);
  const [dialog, setDialog] = useState<DialogMode>({ kind: "none" });
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  useEffect(() => {
    setLocalProjects(projects);
  }, [projects]);

  const activeProjects = useMemo(
    () =>
      localProjects.filter(
        (p) => p.deletedAt === null && p.status !== "archived",
      ),
    [localProjects],
  );

  const archivedProjects = useMemo(
    () =>
      localProjects.filter(
        (p) => p.deletedAt === null && p.status === "archived",
      ),
    [localProjects],
  );

  const deletedProjects = useMemo(
    () => localProjects.filter((p) => p.deletedAt !== null && !isClosedJob(p)),
    [localProjects],
  );

  // Jobs finished through Wrap's Close project. They carry deletedAt so they
  // leave the active list, but they were closed, not thrown away, so they
  // are listed under Closed rather than beside trashed projects.
  const closedJobs = useMemo(() => localProjects.filter(isClosedJob), [localProjects]);

  const searchBase = useMemo(() => {
    let results: ProjectSummary[];
    if (statusFilter === "deleted") {
      results = deletedProjects;
    } else if (statusFilter === "archived") {
      results = archivedProjects;
    } else if (statusFilter === "closed") {
      results = [...activeProjects.filter((p) => p.status === "closed"), ...closedJobs];
    } else {
      results = activeProjects;
      if (statusFilter !== "all") {
        results = results.filter((p) => p.status === statusFilter);
      }
    }

    return results;
  }, [activeProjects, archivedProjects, closedJobs, deletedProjects, statusFilter]);
  const searchResults = useJevSearch(
    search,
    searchBase.map((project) => ({ id: project.id, title: project.title })),
  );
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return searchResults.filter(
      searchBase,
      (project) => project.id,
      (project) =>
        !search.trim() ||
        project.title.toLowerCase().includes(q) ||
        Boolean(project.clientName?.toLowerCase().includes(q)),
    );
  }, [search, searchBase, searchResults]);

  const filterLabel = useMemo(() => {
    if (statusFilter === "all") return "Active";
    if (statusFilter === "archived") return "Archived";
    if (statusFilter === "deleted") return "Deleted";
    const match = PROJECT_STATUSES.find((s) => s.value === statusFilter);
    return match?.label ?? "Projects";
  }, [statusFilter]);

  const closedCount =
    activeProjects.filter((p) => p.status === "closed").length + closedJobs.length;

  const baseCount =
    statusFilter === "deleted"
      ? deletedProjects.length
      : statusFilter === "archived"
        ? archivedProjects.length
        : statusFilter === "closed"
          ? closedCount
          : activeProjects.length;

  const isDeletedView = statusFilter === "deleted";
  const inputClasses =
    "bg-black/60 border border-card-border text-white text-sm px-4 py-2.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";

  const handleRestoreSilent = useCallback(
    async (project: ProjectSummary, undoToken?: string) => {
      const id = project.id;
      setLocalProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, deletedAt: null } : p)),
      );
      try {
        const url = undoToken
          ? `/api/production/projects/${id}/restore?activityId=${encodeURIComponent(undoToken)}`
          : `/api/production/projects/${id}/restore`;
        const res = await fetch(url, { method: "POST" });
        if (!res.ok) throw new Error("Restore failed");
        router.refresh();
      } catch {
        setLocalProjects((prev) =>
          prev.map((p) =>
            p.id === id ? { ...p, deletedAt: project.deletedAt } : p,
          ),
        );
        toast.error("Could not restore project. Try again.");
      }
    },
    [router],
  );

  const handleStatusChange = useCallback(
    async (project: ProjectSummary, nextStatus: ProjectStatus) => {
      if (project.status === nextStatus) return;

      const id = project.id;
      const previousStatus = project.status;
      setUpdatingStatusId(id);
      setLocalProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, status: nextStatus } : p)),
      );

      try {
        const res = await fetch(`/api/production/projects/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        });
        if (!res.ok) throw new Error("Status update failed");

        const nextLabel =
          PROJECT_STATUSES.find((s) => s.value === nextStatus)?.label ??
          nextStatus;

        if (nextStatus === "archived") {
          toast(`Archived "${project.title}"`);
        } else {
          toast(`Status changed to ${nextLabel}`);
        }
        router.refresh();
      } catch {
        setLocalProjects((prev) =>
          prev.map((p) => (p.id === id ? { ...p, status: previousStatus } : p)),
        );
        toast.error("Could not change project status. Try again.");
      } finally {
        setUpdatingStatusId((current) => (current === id ? null : current));
      }
    },
    [router],
  );

  const handleSoftDelete = useCallback(
    async (project: ProjectSummary) => {
      const id = project.id;
      const snapshot = project;
      setLocalProjects((prev) =>
        prev.map((p) =>
          p.id === id ? { ...p, deletedAt: new Date().toISOString() } : p,
        ),
      );
      try {
        const res = await fetch(`/api/production/projects/${id}`, {
          method: "DELETE",
        });
        if (!res.ok) throw new Error("Delete failed");
        // Capture the activity id so Undo can prune *this exact* entry
        // rather than a most-recent-match lookup (which would race with
        // other tabs deleting the same project).
        const data = (await res.json().catch(() => ({}))) as {
          undoToken?: string;
        };
        toast(`Moved "${project.title}" to Deleted`, {
          action: {
            label: "Undo",
            onClick: () => {
              void handleRestoreSilent(snapshot, data.undoToken);
            },
          },
          duration: 8000,
        });
        router.refresh();
      } catch {
        setLocalProjects((prev) =>
          prev.map((p) => (p.id === id ? snapshot : p)),
        );
        toast.error("Could not move project to Deleted. Try again.");
      }
    },
    [router, handleRestoreSilent],
  );

  const handleRestore = useCallback(
    async (project: ProjectSummary) => {
      const id = project.id;
      const previousDeletedAt = project.deletedAt;
      setLocalProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, deletedAt: null } : p)),
      );
      try {
        const res = await fetch(`/api/production/projects/${id}/restore`, {
          method: "POST",
        });
        if (!res.ok) throw new Error("Restore failed");
        toast(`Restored "${project.title}"`);
        router.refresh();
      } catch {
        setLocalProjects((prev) =>
          prev.map((p) =>
            p.id === id ? { ...p, deletedAt: previousDeletedAt } : p,
          ),
        );
        toast.error("Could not restore project. Try again.");
      }
    },
    [router],
  );

  const handlePermanentDelete = useCallback(
    async (project: ProjectSummary) => {
      try {
        const res = await fetch(
          `/api/production/projects/${project.id}/permanent`,
          { method: "DELETE" },
        );
        if (!res.ok) throw new Error("Permanent delete failed");
        setLocalProjects((prev) => prev.filter((p) => p.id !== project.id));
        toast(`Permanently deleted "${project.title}"`);
        router.refresh();
      } catch {
        toast.error("Could not permanently delete. Try again.");
      }
    },
    [router],
  );

  return (
    <AdminPaperPage width="table">
      {pickPrompt ? (
        <p
          role="status"
          className="border-l-2 border-steel pl-3 text-sm text-chrome"
        >
          {pickPrompt}
        </p>
      ) : null}

      <AdminPaperHeader
        title="Projects"
        meta={`${filtered.length} ${filterLabel.toLowerCase()}`}
        action={
          <AddProjectButton
            projects={localProjects
              .filter((p) => p.deletedAt === null)
              .map((p) => ({ id: p.id, title: p.title }))}
          />
        }
      />

      {/* Filters.
          Search used to own a full-width row of its own above the chips, so on
          a workspace with two projects the largest object on the screen was an
          empty box for filtering a list that fits without filtering. It sits
          with the chips now, sized to what a title is, and the page gets that
          row of vertical space back. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
        <button
          onClick={() => setStatusFilter("all")}
          className={`text-[10px] uppercase tracking-widest px-2.5 py-1 border rounded-sm transition-colors ${
            statusFilter === "all"
              ? "bg-steel border-steel text-black"
              : "paper-chip"
          }`}
        >
          Active ({activeProjects.length})
        </button>
        {PROJECT_STATUSES.map((ps) => {
          const count =
            ps.value === "archived"
              ? archivedProjects.length
              : ps.value === "closed"
                ? closedCount
                : activeProjects.filter((p) => p.status === ps.value).length;
          if (count === 0) return null;
          return (
            <button
              key={ps.value}
              onClick={() => setStatusFilter(ps.value)}
              className={`text-[10px] uppercase tracking-widest px-2.5 py-1 border rounded-sm transition-colors ${
                statusFilter === ps.value
                  ? "bg-steel border-steel text-black"
                  : "paper-chip"
              }`}
            >
              {ps.label} ({count})
            </button>
          );
        })}
        {deletedProjects.length > 0 && (
          <button
            onClick={() => setStatusFilter("deleted")}
            className={`text-[10px] uppercase tracking-widest px-2.5 py-1 border rounded-sm transition-colors ${
              statusFilter === "deleted"
                ? "border-red-800/60 text-red-300 bg-red-900/10"
                : "paper-chip"
            }`}
          >
            Deleted ({deletedProjects.length})
          </button>
        )}
        </div>

        <input aria-label="Search by title or client..."
          type="text"
          placeholder="Search titles and clients"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${inputClasses} ml-auto w-full py-2 sm:w-64`}
        />
      </div>

      {/* Table */}
      <div className="dashboard-card">
        <div className="dashboard-card-body p-0">
          {filtered.length === 0 ? (
            // "No projects found" was shown to a filtered list and to a
            // brand-new workspace alike. The first reader needs their filter
            // back; the second needs to know what a project carries.
            projects.length > 0 ? (
              <div className="p-8 text-center">
                <p className="text-muted text-sm">
                  No projects match this status.
                </p>
              </div>
            ) : (
              <div className="p-8">
                <EmptyState
                  title="No projects yet."
                  detail="A project is the job everything else hangs off: the budget, the schedule, call sheets, shot lists, the crew and cast you book, and the invoices you send. Create one with the client, the dates, and a working title, and the rest of the app fills in around it."
                  action={{
                    label: "Create a project",
                    href: "/app/production/projects/new",
                  }}
                  // Getting Started left the sidebar for the account menu, so
                  // a brand-new workspace meets it here, on its first empty list.
                  secondary={{
                    label: "See how a job runs: Getting Started",
                    href: "/app/getting-started",
                  }}
                />
              </div>
            )
          ) : (
            <div className="overflow-x-auto">
              {/* The subject column takes w-full so every pixel of slack goes
                  to the project name, and the data columns hug their content.
                  Before this, the title wrapped to three lines in a starved
                  column while Type held one word across an eighth of the
                  table and the right third of the sheet stood empty. */}
              <table className="ledger">
                <thead>
                  <tr>
                    <th scope="col">Project</th>
                    <th scope="col" className="ledger-hug">
                      Status
                    </th>
                    <th scope="col" className="ledger-hug hidden md:table-cell">
                      Type
                    </th>
                    <th scope="col"
                      className={`ledger-hug ${isDeletedView ? "" : "hidden lg:table-cell"}`}
                    >
                      {isDeletedView ? "Deleted" : "Dates"}
                    </th>
                    <th scope="col" className="ledger-hug text-right hidden lg:table-cell">
                      Budget
                    </th>
                    <th scope="col" className="ledger-hug text-right hidden xl:table-cell">
                      Sheets
                    </th>
                    <th scope="col" className="ledger-hug text-right hidden xl:table-cell">
                      Shots
                    </th>
                    <th scope="col" className="ledger-hug text-right hidden xl:table-cell">
                      Days
                    </th>
                    <th scope="col" className="ledger-hug w-16" aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((p) => (
                    <tr key={p.id} className="group transition-colors">
                      {/* Client had a column of its own, which cost the title
                          the width it needed and split one job across two
                          cells. It reads as the second line of the thing it
                          belongs to. */}
                      <td>
                        <Link
                          href={
                            isClosedJob(p)
                              ? `/app/production/projects/${p.id}/wrap`
                              : `/app/production/projects/${p.id}`
                          }
                          className="ledger-subject"
                        >
                          {p.title}
                        </Link>
                        {p.clientName ? (
                          <span className="ledger-support mt-0.5 block">
                            {p.clientName}
                          </span>
                        ) : null}
                        <ExampleRecordTag recordId={p.id} />
                        {p.openClientRequests && !p.deletedAt ? (
                          <Link
                            href="/app/portal/requests"
                            className="ml-2 inline-block align-middle border border-card-border px-1.5 py-0.5 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-steel"
                          >
                            {p.openClientRequests === 1
                              ? "1 client request"
                              : `${p.openClientRequests} client requests`}
                          </Link>
                        ) : null}
                      </td>
                      <td>
                        {p.deletedAt ? (
                          <StatusBadge status={p.status} />
                        ) : (
                          <StatusSelect
                            status={p.status}
                            disabled={updatingStatusId === p.id}
                            onChange={(nextStatus) => {
                              void handleStatusChange(p, nextStatus);
                            }}
                          />
                        )}
                      </td>
                      <td className="hidden md:table-cell">
                        <span className="ledger-meta">
                          {p.projectType
                            ? PROJECT_TYPE_LABELS[p.projectType] || p.projectType
                            : ""}
                        </span>
                      </td>
                      <td className={isDeletedView ? "" : "hidden lg:table-cell"}>
                        <span className="ledger-meta">
                          {isDeletedView
                            ? p.deletedAt
                              ? relativeTime(p.deletedAt)
                              : ""
                            : formatDateRange(p.startDate, p.endDate)}
                        </span>
                      </td>
                      <td className="text-right hidden lg:table-cell">
                        <span className="ledger-figure ledger-figure--quiet">
                          {formatBudget(p.budgetLow, p.budgetHigh)}
                        </span>
                      </td>
                      <td className="text-right hidden xl:table-cell">
                        <span className="ledger-figure ledger-figure--quiet">
                          {p._count?.callSheets ?? 0}
                        </span>
                      </td>
                      <td className="text-right hidden xl:table-cell">
                        <span className="ledger-figure ledger-figure--quiet">
                          {p._count?.shotLists ?? 0}
                        </span>
                      </td>
                      <td className="text-right hidden xl:table-cell">
                        <span className="ledger-figure ledger-figure--quiet">
                          {p._count?.scheduleDays ?? 0}
                        </span>
                      </td>
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                          {isClosedJob(p) ? (
                            // Reopening a closed job is its own decision, with
                            // its own route, on the job's Wrap page.
                            <Link
                              href={`/app/production/projects/${p.id}/wrap`}
                              title="Review the closeout or reopen the job"
                              className="px-1.5 py-1 text-[10px] uppercase tracking-widest text-muted hover:text-steel transition-colors font-[family-name:var(--font-heading)]"
                            >
                              Wrap
                            </Link>
                          ) : isDeletedView ? (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleRestore(p);
                                }}
                                aria-label={`Restore "${p.title}"`}
                                title="Restore"
                                className="p-1.5 rounded text-muted hover:text-emerald-400 hover:bg-emerald-900/20 transition-colors"
                              >
                                <RestoreIcon className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDialog({ kind: "permanent", project: p });
                                }}
                                aria-label={`Permanently delete "${p.title}"`}
                                title="Permanently delete"
                                className="p-1.5 rounded text-muted hover:text-red-400 hover:bg-red-900/20 transition-colors"
                              >
                                <TrashIcon className="h-4 w-4" />
                              </button>
                            </>
                          ) : (
                            <>
                              {p.status === "archived" ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleStatusChange(p, "pre_production");
                                  }}
                                  aria-label={`Restore "${p.title}" to active projects`}
                                  title="Restore to active"
                                  className="p-1.5 rounded text-muted hover:text-emerald-400 hover:bg-emerald-900/20 transition-colors"
                                >
                                  <RestoreIcon className="h-4 w-4" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleStatusChange(p, "archived");
                                  }}
                                  aria-label={`Archive "${p.title}"`}
                                  title="Archive"
                                  className="p-1.5 rounded text-muted hover:text-steel hover:bg-steel/10 transition-colors"
                                >
                                  <ArchiveIcon className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDialog({ kind: "soft", project: p });
                                }}
                                aria-label={`Move "${p.title}" to Deleted`}
                                title="Move to Deleted"
                                className="p-1.5 rounded text-muted hover:text-red-400 hover:bg-red-900/20 transition-colors"
                              >
                                <TrashIcon className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* A sentence, so it is set as one. All caps is for compact labels. */}
      <p className="text-muted text-xs">
        Showing {filtered.length} of {baseCount} {filterLabel.toLowerCase()} projects
      </p>

      <ConfirmDialog
        open={dialog.kind === "soft"}
        title="Move to Deleted?"
        message={
          dialog.kind === "soft"
            ? `"${dialog.project.title}" will move to Deleted. You can restore it from the Deleted view.`
            : ""
        }
        confirmLabel="Move to Deleted"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => {
          if (dialog.kind === "soft") {
            const project = dialog.project;
            setDialog({ kind: "none" });
            void handleSoftDelete(project);
          }
        }}
        onCancel={() => setDialog({ kind: "none" })}
      />

      <ConfirmDialog
        open={dialog.kind === "permanent"}
        title="Permanently delete?"
        message={
          dialog.kind === "permanent"
            ? `"${dialog.project.title}" will be permanently removed along with all attached data: call sheets, shot lists, schedule days, crew assignments, estimates, treatments, locations, packets, and other linked records. This cannot be undone. Type the project title to confirm.`
            : ""
        }
        confirmLabel="Permanently delete"
        cancelLabel="Cancel"
        destructive
        requireTextMatch={
          dialog.kind === "permanent" ? dialog.project.title : undefined
        }
        onConfirm={() => {
          if (dialog.kind === "permanent") {
            const project = dialog.project;
            setDialog({ kind: "none" });
            void handlePermanentDelete(project);
          }
        }}
        onCancel={() => setDialog({ kind: "none" })}
      />
    </AdminPaperPage>
  );
}
