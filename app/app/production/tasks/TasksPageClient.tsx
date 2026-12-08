"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useEffect } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { formatAdminDate } from "@/lib/dates";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { readApiError } from "@/lib/safe-error";
import type {
  CrossProjectTask,
  TaskChecklistEntry,
} from "@/lib/production-types";
import {
  TASK_CATEGORIES,
  INTERNAL_TASK_CATEGORIES,
  TASK_DEPARTMENTS,
  TASK_PRIORITIES,
  DEFAULT_COLUMNS,
} from "@/lib/production-types";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

type TaskScope = "all" | "project" | "internal";

/**
 * One row of GET /api/production/tasks, which is not a whole task.
 *
 * That list reads `_count.checklist` and never the checklist rows, so a row
 * cannot be handed to the detail panel. Typing the list as CrossProjectTask
 * (whose `checklist` is required) is what let both failure paths in selectTask
 * pass a row straight to a panel that opens with `task.checklist.filter`. The
 * toast said "Showing summary only" and the page went blank under the error
 * boundary instead. Omitting the field here makes that a compile error.
 */
type TaskListRow = Omit<CrossProjectTask, "checklist">;

/**
 * What a task detail read adds to a row.
 *
 * Both detail routes return the checklist, and both return `board` as
 * `{ projectId }` alone: no id, no project. Spreading that over a list row
 * therefore REPLACED a board that carried the project name, which is why a
 * project task lost its "Project Title ->" link the moment it was selected.
 * Every merge below re-pins `board` from the row for that reason.
 */
type TaskDetail = Partial<CrossProjectTask> & {
  checklist?: TaskChecklistEntry[];
};

type DetailState =
  | { kind: "empty" }
  | { kind: "loading"; row: TaskListRow }
  | { kind: "error"; row: TaskListRow; message: string }
  | { kind: "loaded"; task: CrossProjectTask };

/** Which task the right-hand panel is about, loaded or not. */
function openTaskId(state: DetailState): string | null {
  if (state.kind === "empty") return null;
  return state.kind === "loaded" ? state.task.id : state.row.id;
}

interface FiltersState {
  projectId: string;
  assigneeId: string;
  priority: string;
  dueBefore: string;
}

interface AdminUser {
  id: string;
  name: string;
}

interface Project {
  id: string;
  title: string;
}

/** Route API calls to project or internal endpoints based on projectId */
function apiPath(projectId: string | null, ...segments: string[]) {
  const base = projectId
    ? `/api/production/tasks/boards/${projectId}/tasks`
    : `/api/production/tasks/internal/tasks`;
  return segments.length > 0 ? `${base}/${segments.join("/")}` : base;
}

export default function TasksPageClient() {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [tasks, setTasks] = useState<TaskListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<DetailState>({ kind: "empty" });
  const selectedTask = detail.kind === "loaded" ? detail.task : null;
  const [scope, setScope] = useState<TaskScope>("all");
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [filters, setFilters] = useState<FiltersState>({
    projectId: "",
    assigneeId: "",
    priority: "",
    dueBefore: "",
  });
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  // New task form
  const [showNewTask, setShowNewTask] = useState(false);
  const [newTaskProjectId, setNewTaskProjectId] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");

  // Collapsed groups state. To Do is collapsed by default because the
  // full backlog is overwhelming on landing (often 200+ rows); the user
  // can expand it deliberately. Done stays collapsed for the same reason.
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    new Set(["To Do", "Done"]),
  );

  async function fetchTasks() {
    const params = new URLSearchParams();
    if (scope !== "all") params.set("scope", scope);
    if (filters.projectId) params.set("projectId", filters.projectId);
    if (filters.assigneeId) params.set("assigneeId", filters.assigneeId);
    if (filters.priority) params.set("priority", filters.priority);
    if (filters.dueBefore) params.set("dueBefore", filters.dueBefore);
    if (criticalOnly) params.set("criticalOnly", "true");

    try {
      const res = await fetch(`/api/production/tasks?${params}`);
      if (res.ok) {
        setTasks(await res.json());
      } else {
        toast.error("Could not load tasks. Try again.");
      }
    } catch (err) {
      console.error("[TasksPageClient] fetchTasks failed", err);
      toast.error("Network error loading tasks. Check your connection.");
    } finally {
      setLoading(false);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    fetchTasks();
  }, [
    scope,
    filters.projectId,
    filters.assigneeId,
    filters.priority,
    filters.dueBefore,
    criticalOnly,
  ]);

  useEffect(() => {
    const loadMeta = async () => {
      try {
        const [usersRes, projectsRes] = await Promise.all([
          fetch("/api/app/users"),
          fetch("/api/production/projects"),
        ]);
        if (usersRes.ok) setUsers(await usersRes.json());
        if (projectsRes.ok) setProjects(await projectsRes.json());
        if (!usersRes.ok || !projectsRes.ok) {
          toast.error(
            "Could not load task filters. Some options may be missing.",
          );
        }
      } catch (err) {
        console.error("[TasksPageClient] loadMeta failed", err);
        toast.error("Network error loading task filters.");
      }
    };
    loadMeta();
  }, []);

  /** Apply a write's response to the open task, leaving a failed panel alone. */
  function patchOpenTask(taskId: string, patch: Partial<TaskListRow>) {
    setDetail((prev) =>
      prev.kind === "loaded" && prev.task.id === taskId
        ? {
            kind: "loaded",
            task: { ...prev.task, ...patch, board: prev.task.board },
          }
        : prev,
    );
  }

  async function selectTask(row: TaskListRow) {
    setDetail({ kind: "loading", row });
    try {
      const res = await fetch(apiPath(row.board.projectId, row.id));
      if (!res.ok) {
        setDetail({
          kind: "error",
          row,
          message: await readApiError(res, "This task could not be opened."),
        });
        return;
      }
      const loaded = (await res.json()) as TaskDetail;
      setDetail({
        kind: "loaded",
        task: {
          ...row,
          ...loaded,
          board: row.board,
          checklist: loaded.checklist ?? [],
        },
      });
    } catch (err) {
      console.error("[TasksPageClient] selectTask failed", err);
      setDetail({ kind: "error", row, message: loadFailureMessage(err, "this task") });
    }
  }

  async function handleUpdateTask(
    taskId: string,
    projectId: string | null,
    data: Record<string, unknown>,
  ) {
    try {
      const res = await fetch(apiPath(projectId, taskId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (res.ok) {
        const updated = (await res.json()) as Partial<TaskListRow>;
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, ...updated, board: t.board } : t,
          ),
        );
        patchOpenTask(taskId, updated);
      } else {
        toast.error(await readApiError(res, "Could not update task. Try again."));
      }
    } catch (err) {
      console.error("[TasksPageClient] handleUpdateTask failed", err);
      toast.error("Network error updating task.");
    }
  }

  async function handleDeleteTask(taskId: string, projectId: string | null) {
    if (!(await confirm({ message: "Delete this task?", destructive: true })))
      return;
    try {
      const res = await fetch(apiPath(projectId, taskId), {
        method: "DELETE",
      });
      if (res.ok) {
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
        // Closes the panel whether the deleted task was open, still opening, or
        // sitting in a failed state.
        setDetail((prev) =>
          openTaskId(prev) === taskId ? { kind: "empty" } : prev,
        );
      } else {
        toast.error(await readApiError(res, "Could not delete task. Try again."));
      }
    } catch (err) {
      console.error("[TasksPageClient] handleDeleteTask failed", err);
      toast.error("Network error deleting task.");
    }
  }

  async function refreshSelectedTask(taskId: string, projectId: string | null) {
    try {
      const res = await fetch(apiPath(projectId, taskId));
      if (res.ok) {
        const loaded = (await res.json()) as TaskDetail;
        setDetail((prev) =>
          prev.kind === "loaded" && prev.task.id === taskId
            ? {
                kind: "loaded",
                task: {
                  ...prev.task,
                  ...loaded,
                  board: prev.task.board,
                  checklist: loaded.checklist ?? prev.task.checklist,
                },
              }
            : prev,
        );
      } else {
        toast.error("Could not refresh task. Some details may be stale.");
      }
    } catch (err) {
      console.error("[TasksPageClient] refreshSelectedTask failed", err);
      toast.error("Network error refreshing task.");
    }
  }

  async function handleAddChecklist(
    taskId: string,
    projectId: string | null,
    text: string,
  ) {
    try {
      const res = await fetch(apiPath(projectId, taskId, "checklist"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        await refreshSelectedTask(taskId, projectId);
        fetchTasks();
      } else {
        toast.error("Could not add checklist item. Try again.");
      }
    } catch (err) {
      console.error("[TasksPageClient] handleAddChecklist failed", err);
      toast.error("Network error adding checklist item.");
    }
  }

  async function handleToggleChecklist(
    taskId: string,
    projectId: string | null,
    itemId: string,
    completed: boolean,
  ) {
    try {
      const res = await fetch(apiPath(projectId, taskId, "checklist", itemId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed }),
      });
      if (res.ok) {
        await refreshSelectedTask(taskId, projectId);
        fetchTasks();
      } else {
        toast.error("Could not update checklist item. Try again.");
      }
    } catch (err) {
      console.error("[TasksPageClient] handleToggleChecklist failed", err);
      toast.error("Network error updating checklist item.");
    }
  }

  async function handleDeleteChecklist(
    taskId: string,
    projectId: string | null,
    itemId: string,
  ) {
    try {
      const res = await fetch(apiPath(projectId, taskId, "checklist", itemId), {
        method: "DELETE",
      });
      if (res.ok) {
        await refreshSelectedTask(taskId, projectId);
        fetchTasks();
      } else {
        toast.error("Could not delete checklist item. Try again.");
      }
    } catch (err) {
      console.error("[TasksPageClient] handleDeleteChecklist failed", err);
      toast.error("Network error deleting checklist item.");
    }
  }

  async function handleCreateTask() {
    if (!newTaskTitle.trim()) return;

    if (scope === "internal") {
      try {
        const res = await fetch("/api/production/tasks/internal/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: newTaskTitle.trim() }),
        });
        if (res.ok) {
          setNewTaskTitle("");
          setShowNewTask(false);
          fetchTasks();
        } else {
          toast.error("Could not create task. Try again.");
        }
      } catch (err) {
        console.error(
          "[TasksPageClient] handleCreateTask internal failed",
          err,
        );
        toast.error("Network error creating task.");
      }
    } else {
      if (!newTaskProjectId) return;

      try {
        // Ensure project board exists.
        const boardRes = await fetch(
          `/api/production/tasks/boards/${newTaskProjectId}`,
        );
        const boardPayload = boardRes.ok
          ? ((await boardRes.json().catch(() => null)) as {
              needsSetup?: boolean;
            } | null)
          : null;
        if (boardRes.status === 404 || boardPayload?.needsSetup) {
          const createBoardRes = await fetch(
            `/api/production/tasks/boards/${newTaskProjectId}`,
            { method: "POST" },
          );
          if (!createBoardRes.ok) {
            toast.error("Could not create task board. Try again.");
            return;
          }
        } else if (!boardRes.ok) {
          toast.error("Could not load task board. Try again.");
          return;
        }

        const res = await fetch(
          `/api/production/tasks/boards/${newTaskProjectId}/tasks`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: newTaskTitle.trim() }),
          },
        );

        if (res.ok) {
          setNewTaskTitle("");
          setNewTaskProjectId("");
          setShowNewTask(false);
          fetchTasks();
        } else {
          toast.error("Could not create task. Try again.");
        }
      } catch (err) {
        console.error("[TasksPageClient] handleCreateTask project failed", err);
        toast.error("Network error creating task.");
      }
    }
  }

  // Group tasks by status
  const columns = DEFAULT_COLUMNS;
  const groupedTasks: Record<string, TaskListRow[]> = {};
  for (const col of columns) {
    groupedTasks[col] = tasks.filter((t) => t.status === col);
  }
  const otherTasks = tasks.filter((t) => !columns.includes(t.status));
  if (otherTasks.length > 0) {
    groupedTasks["Other"] = otherTasks;
  }

  function toggleGroup(group: string) {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }

  function formatDueDate(dateStr: string | null): {
    text: string;
    urgent: boolean;
  } {
    if (!dateStr) return { text: "", urgent: false };
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = date.getTime() - now.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    const formatted = formatAdminDate(date, {
      month: "short",
      day: "numeric",
    });
    if (diffDays < 0) return { text: `${formatted} (overdue)`, urgent: true };
    if (diffDays <= 2)
      return { text: `${formatted} (${diffDays}d)`, urgent: true };
    return { text: formatted, urgent: false };
  }

  const selectClasses =
    "bg-black/60 border border-card-border text-white text-sm px-3 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors";

  if (loading) {
    return (
      <AdminPaperPage width="wide">
        <div className="p-6 text-center text-muted text-sm">Loading tasks...</div>
      </AdminPaperPage>
    );
  }

  const scopeTabs: { key: TaskScope; label: string }[] = [
    { key: "all", label: "All Tasks" },
    { key: "project", label: "Project Tasks" },
    { key: "internal", label: "Internal" },
  ];

  return (
    <AdminPaperPage width="wide">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Tasks
          </h1>
          <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
            {criticalOnly
              ? `${tasks.filter((t) => t.status !== "Done").length} actions needed`
              : `${tasks.length} total`}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] cursor-pointer">
            <input
              type="checkbox"
              checked={criticalOnly}
              onChange={(e) => setCriticalOnly(e.target.checked)}
              className="accent-steel"
            />
            Critical only
          </label>
          <button
            onClick={() => setShowNewTask(true)}
            className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors"
          >
            + New Task
          </button>
        </div>
      </div>

      {/* Scope Tabs */}
      <div className="flex gap-0 border-b border-card-border">
        {scopeTabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => {
              setScope(tab.key);
              setDetail({ kind: "empty" });
              if (tab.key === "internal") {
                setFilters((f) => ({ ...f, projectId: "" }));
              }
            }}
            className={`text-[10px] uppercase tracking-widest px-4 py-2 transition-colors border-b-2 ${
              scope === tab.key
                ? "text-white border-steel"
                : "text-muted border-transparent hover:text-white/70"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* New Task Inline Form */}
      {showNewTask && (
        <div className="dashboard-card">
          <div className="dashboard-card-body">
            <div className="flex items-end gap-3">
              {scope !== "internal" && (
                <div className="flex-1">
                  <label
                    htmlFor="tasks-page-client-project"
                    className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
                  >
                    Project *
                  </label>
                  <select
                    id="tasks-page-client-project"
                    value={newTaskProjectId}
                    onChange={(e) => setNewTaskProjectId(e.target.value)}
                    className={selectClasses + " w-full mt-1"}
                  >
                    <option value="">Select project...</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className={scope === "internal" ? "flex-1" : "flex-[2]"}>
                <label
                  htmlFor="tasks-page-client-title"
                  className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
                >
                  Title *
                </label>
                <input
                  id="tasks-page-client-title"
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder={
                    scope === "internal"
                      ? "Internal task title..."
                      : "Task title..."
                  }
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-1.5 mt-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                  onKeyDown={(e) => e.key === "Enter" && handleCreateTask()}
                />
              </div>
              <button
                onClick={handleCreateTask}
                disabled={
                  !newTaskTitle.trim() ||
                  (scope !== "internal" && !newTaskProjectId)
                }
                className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors disabled:opacity-50"
              >
                Add
              </button>
              <button
                onClick={() => {
                  setShowNewTask(false);
                  setNewTaskTitle("");
                  setNewTaskProjectId("");
                }}
                className="text-[10px] uppercase tracking-widest text-muted hover:text-white px-2 py-1.5 transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        {scope !== "internal" && (
          <select
            value={filters.projectId}
            onChange={(e) =>
              setFilters({ ...filters, projectId: e.target.value })
            }
            className={selectClasses}
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        )}
        <select
          value={filters.assigneeId}
          onChange={(e) =>
            setFilters({ ...filters, assigneeId: e.target.value })
          }
          className={selectClasses}
        >
          <option value="">All Assignees</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <select
          value={filters.priority}
          onChange={(e) => setFilters({ ...filters, priority: e.target.value })}
          className={selectClasses}
        >
          <option value="">All Priorities</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Due by
          </span>
          <input
            type="date"
            value={filters.dueBefore}
            onChange={(e) =>
              setFilters({ ...filters, dueBefore: e.target.value })
            }
            className={selectClasses}
          />
        </div>
      </div>

      {/* Task List + Detail Panel */}
      <div className="flex min-h-[500px] gap-0 dashboard-card overflow-hidden">
        {/* Left: Task list */}
        <div className="flex-1 overflow-y-auto border-r border-card-border">
          {Object.entries(groupedTasks).map(([group, groupTasks]) => {
            if (groupTasks.length === 0 && group !== "To Do") return null;
            const collapsed = collapsedGroups.has(group);

            return (
              <div key={group}>
                <button
                  onClick={() => toggleGroup(group)}
                  className="w-full px-4 py-1.5 bg-black/40 border-b border-card-border/50 text-left flex items-center gap-2"
                >
                  <span className="text-muted text-[10px]">
                    {collapsed ? "▶" : "▼"}
                  </span>
                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    {group}
                  </span>
                  <span className="text-[10px] text-muted">
                    ({groupTasks.length})
                  </span>
                </button>

                {!collapsed &&
                  groupTasks.map((task) => {
                    const due = formatDueDate(task.dueDate);
                    // Marks the row while its detail is still loading or has
                    // failed, so the panel on the right is never about a task
                    // the list does not visibly point at.
                    const isSelected = openTaskId(detail) === task.id;
                    const isInternal = task.board.projectId === null;

                    return (
                      <div
                        key={task.id}
                        onClick={() => selectTask(task)}
                        className={`flex items-center gap-3 px-4 py-2.5 border-b border-card-border/30 cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-white/5 border-l-2 border-l-steel"
                            : "hover:bg-white/[0.02] border-l-2 border-l-transparent"
                        }`}
                      >
                        {/* Quick complete checkbox */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUpdateTask(task.id, task.board.projectId, {
                              status: task.status === "Done" ? "To Do" : "Done",
                            });
                          }}
                          className={`w-3.5 h-3.5 rounded-sm border flex-shrink-0 flex items-center justify-center ${
                            task.status === "Done"
                              ? "border-green-600 bg-green-600/20 text-green-400"
                              : "border-card-border hover:border-steel"
                          }`}
                        >
                          {task.status === "Done" && (
                            <span className="text-[8px]">✓</span>
                          )}
                        </button>

                        <div className="flex-1 min-w-0">
                          <div
                            className={`text-sm truncate ${
                              task.status === "Done"
                                ? "text-muted line-through"
                                : "text-white"
                            }`}
                          >
                            {task.title}
                            <ExampleRecordTag recordId={task.id} />
                          </div>
                          <div className="text-[10px] text-muted/60 mt-0.5">
                            {isInternal ? (
                              <span className="text-amber-500/70">
                                Internal
                              </span>
                            ) : (
                              task.board.project?.title
                            )}
                          </div>
                        </div>

                        {/* Tags */}
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {task.priority === "high" && (
                            <span className="text-[8px] uppercase tracking-wide bg-red-900/30 text-red-400 px-1.5 py-0.5 rounded">
                              High
                            </span>
                          )}
                          {task.department && (
                            <span className="text-[8px] uppercase tracking-wide bg-white/5 text-muted px-1.5 py-0.5 rounded">
                              {task.department}
                            </span>
                          )}
                          {task.category && (
                            <span className="text-[8px] uppercase tracking-wide bg-white/5 text-muted px-1.5 py-0.5 rounded">
                              {task.category}
                            </span>
                          )}
                          {task.assignee && (
                            <div className="w-5 h-5 rounded-full bg-blue-800 text-[8px] flex items-center justify-center text-white flex-shrink-0">
                              {task.assignee.name
                                .split(" ")
                                .map((n) => n[0])
                                .join("")
                                .slice(0, 2)}
                            </div>
                          )}
                          {due.text && (
                            <span
                              className={`text-[10px] ${due.urgent ? "text-red-400" : "text-muted"}`}
                            >
                              {due.text}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            );
          })}

          {tasks.length === 0 && (
            <div className="p-8 text-center text-muted text-sm">
              {scope === "internal"
                ? "No internal tasks yet. New Task above adds one that belongs to the studio rather than to a project."
                : "No tasks found. Create a task or adjust your filters."}
            </div>
          )}
        </div>

        {/* Right: Detail panel */}
        {selectedTask ? (
          <TaskDetailPanel
            task={selectedTask}
            users={users}
            isInternal={selectedTask.board.projectId === null}
            onUpdate={(data) =>
              handleUpdateTask(
                selectedTask.id,
                selectedTask.board.projectId,
                data,
              )
            }
            onDelete={() =>
              handleDeleteTask(selectedTask.id, selectedTask.board.projectId)
            }
            onAddChecklist={(text) =>
              handleAddChecklist(
                selectedTask.id,
                selectedTask.board.projectId,
                text,
              )
            }
            onToggleChecklist={(itemId, completed) =>
              handleToggleChecklist(
                selectedTask.id,
                selectedTask.board.projectId,
                itemId,
                completed,
              )
            }
            onDeleteChecklist={(itemId) =>
              handleDeleteChecklist(
                selectedTask.id,
                selectedTask.board.projectId,
                itemId,
              )
            }
          />
        ) : detail.kind === "loading" ? (
          <div className="w-80 flex-shrink-0 p-5 text-sm text-muted">
            Opening {detail.row.title}...
          </div>
        ) : detail.kind === "error" ? (
          <div className="w-80 flex-shrink-0 space-y-3 p-5">
            <LoadFailureNotice
              what="this task"
              detail={detail.message}
              onRetry={() => void selectTask(detail.row)}
            />
            <p className="text-xs leading-relaxed text-muted">
              The row is still in the list on the left, and its title, status,
              due date and assignee are what that list already read. The
              checklist and notes are stored on the task itself, and those are
              what did not load.
            </p>
          </div>
        ) : (
          <div className="w-80 flex items-center justify-center text-muted text-sm">
            Select a task to view details
          </div>
        )}
      </div>
      {ConfirmDialogEl}
    </AdminPaperPage>
  );
}

// ── Detail Panel ──────────────────────────────────────────

interface TaskDetailPanelProps {
  task: CrossProjectTask;
  users: AdminUser[];
  isInternal: boolean;
  onUpdate: (data: Record<string, unknown>) => void;
  onDelete: () => void;
  onAddChecklist: (text: string) => void;
  onToggleChecklist: (itemId: string, completed: boolean) => void;
  onDeleteChecklist: (itemId: string) => void;
}

function TaskDetailPanel({
  task,
  users,
  isInternal,
  onUpdate,
  onDelete,
  onAddChecklist,
  onToggleChecklist,
  onDeleteChecklist,
}: TaskDetailPanelProps) {
  const [checklistText, setChecklistText] = useState("");

  const labelClasses =
    "text-[10px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)]";
  const selectClasses =
    "bg-black/60 border border-card-border text-white text-sm px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors w-full";

  const completedCount = task.checklist.filter((c) => c.completed).length;
  const categoryOptions = isInternal
    ? INTERNAL_TASK_CATEGORIES
    : TASK_CATEGORIES;

  return (
    <div className="w-80 overflow-y-auto p-5 space-y-5">
      {/* Title */}
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-semibold text-white leading-tight">
          {task.title}
        </h2>
        <button
          onClick={onDelete}
          className="text-muted hover:text-red-400 text-xs flex-shrink-0"
        >
          Delete
        </button>
      </div>

      {/* Source link */}
      {isInternal ? (
        <span className="text-[11px] text-amber-500/70 uppercase tracking-widest font-[family-name:var(--font-heading)]">
          Internal Task
        </span>
      ) : task.board.project ? (
        <Link
          href={`/app/production/tasks/${task.board.projectId}`}
          className="text-[11px] text-[#2f6b7a] hover:text-[#2f6b7a] transition-colors"
        >
          {task.board.project.title} →
        </Link>
      ) : null}

      {/* Properties */}
      <div className="grid grid-cols-[80px_1fr] gap-y-3 gap-x-3">
        <span className={labelClasses}>Status</span>
        <select
          value={task.status}
          onChange={(e) => onUpdate({ status: e.target.value })}
          className={selectClasses}
        >
          {DEFAULT_COLUMNS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <span className={labelClasses}>Assignee</span>
        <select
          value={task.assigneeId || ""}
          onChange={(e) => onUpdate({ assigneeId: e.target.value || null })}
          className={selectClasses}
        >
          <option value="">Unassigned</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>

        <span className={labelClasses}>Due Date</span>
        <input
          type="date"
          value={task.dueDate ? task.dueDate.split("T")[0] : ""}
          onChange={(e) => onUpdate({ dueDate: e.target.value || null })}
          className={selectClasses}
        />

        <span className={labelClasses}>Priority</span>
        <select
          value={task.priority}
          onChange={(e) => onUpdate({ priority: e.target.value })}
          className={selectClasses}
        >
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        {!isInternal && (
          <>
            <span className={labelClasses}>Dept</span>
            <select
              value={task.department || ""}
              onChange={(e) => onUpdate({ department: e.target.value || null })}
              className={selectClasses}
            >
              <option value="">None</option>
              {TASK_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </>
        )}

        <span className={labelClasses}>Category</span>
        <select
          value={task.category || ""}
          onChange={(e) => onUpdate({ category: e.target.value || null })}
          className={selectClasses}
        >
          <option value="">None</option>
          {categoryOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Divider */}
      <div className="border-t border-card-border" />

      {/* Checklist */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className={labelClasses}>Checklist</span>
          {task.checklist.length > 0 && (
            <span className="text-[10px] text-muted">
              {completedCount} / {task.checklist.length}
            </span>
          )}
        </div>

        {task.checklist.length > 0 && (
          <progress
            aria-label="Checklist completion"
            className="mb-3 h-1 w-full overflow-hidden rounded accent-green-600 [&::-webkit-progress-bar]:rounded [&::-webkit-progress-bar]:bg-card-border/30 [&::-webkit-progress-value]:rounded [&::-webkit-progress-value]:bg-green-600 [&::-moz-progress-bar]:rounded [&::-moz-progress-bar]:bg-green-600"
            max={task.checklist.length}
            value={completedCount}
          />
        )}

        <div className="space-y-1">
          {task.checklist.map((item) => (
            <div key={item.id} className="flex items-center gap-2 group">
              <button
                onClick={() => onToggleChecklist(item.id, !item.completed)}
                aria-label={
                  item.completed
                    ? "Mark checklist item incomplete"
                    : "Mark checklist item complete"
                }
                className={`text-xs ${item.completed ? "text-green-400" : "text-muted"}`}
              >
                {item.completed ? "☑" : "☐"}
              </button>
              <span
                className={`text-sm flex-1 ${
                  item.completed ? "text-muted line-through" : "text-white"
                }`}
              >
                {item.text}
              </span>
              <button
                onClick={() => onDeleteChecklist(item.id)}
                aria-label="Delete checklist item"
                className="text-muted hover:text-red-400 text-xs opacity-0 group-hover:opacity-100 transition-opacity"
              >
                ✕
              </button>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (checklistText.trim()) {
              onAddChecklist(checklistText.trim());
              setChecklistText("");
            }
          }}
          className="mt-2"
        >
          <input
            aria-label="Add checklist item..."
            type="text"
            value={checklistText}
            onChange={(e) => setChecklistText(e.target.value)}
            placeholder="Add checklist item..."
            className="w-full bg-transparent border-b border-card-border/50 text-sm text-white py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted/30"
          />
        </form>
      </div>

      {/* Divider */}
      <div className="border-t border-card-border" />

      {/* Notes */}
      <div>
        <span className={labelClasses}>Notes</span>
        <textarea
          aria-label="Add notes..."
          defaultValue={task.notes || ""}
          onBlur={(e) => onUpdate({ notes: e.target.value })}
          placeholder="Add notes..."
          rows={4}
          className="w-full bg-black/40 border border-card-border text-sm text-white p-2 mt-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors resize-none placeholder:text-muted/30"
        />
      </div>
    </div>
  );
}
