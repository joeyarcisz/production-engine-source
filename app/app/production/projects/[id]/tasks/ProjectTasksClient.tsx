"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { formatAdminDate } from "@/lib/dates";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { readApiError } from "@/lib/safe-error";
import type { TaskBoardDetail, TaskItem } from "@/lib/production-types";
import {
  TASK_CATEGORIES,
  TASK_DEPARTMENTS,
  TASK_PRIORITIES,
} from "@/lib/production-types";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface ProjectTasksClientProps {
  project: { id: string; title: string };
}

interface AdminUser {
  id: string;
  name: string;
}

type SaveState = "idle" | "saving" | "saved" | "failed";

type TaskBoardResponse =
  | TaskBoardDetail
  | {
      needsSetup: true;
      project: { id: string; title: string };
      columns: string[];
      tasks: TaskItem[];
    };

function isSetupNeededTaskBoard(
  data: TaskBoardResponse,
): data is Extract<TaskBoardResponse, { needsSetup: true }> {
  return "needsSetup" in data && data.needsSetup === true;
}

export default function ProjectTasksClient({
  project,
}: ProjectTasksClientProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const isProjectClosed = useProjectClosed();
  const [board, setBoard] = useState<TaskBoardDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [showNewTask, setShowNewTask] = useState(false);
  const [creatingTask, setCreatingTask] = useState(false);
  const taskCreatePending = useRef(false);
  const [checklistDrafts, setChecklistDrafts] = useState<Record<string, string>>({});
  const [checklistSaves, setChecklistSaves] = useState<Record<string, SaveState>>({});
  const checklistPending = useRef(new Set<string>());
  const [notesDrafts, setNotesDrafts] = useState<Record<string, string>>({});
  const [notesSaves, setNotesSaves] = useState<Record<string, SaveState>>({});
  const notesPending = useRef(new Set<string>());
  const taskDetailHeading = useRef<HTMLHeadingElement>(null);
  const taskListStart = useRef<HTMLButtonElement>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    new Set(["Done"]),
  );
  const [writeError, setWriteError] = useState<string | null>(null);

  /**
   * Every write on this board refetches to show its own result, so a refused
   * one is invisible: the board comes back saying exactly what it said before
   * and nothing explains why. Worse, three of the checklist writes never
   * bound the response at all, so they refetched whether or not the item was
   * ever created.
   *
   * Returning Response | null is what forces each call site to branch. A
   * version that returned the response regardless would leave them all
   * ignoring it while still looking converted.
   */
  const attempt = useCallback(
    async (what: string, run: () => Promise<Response>): Promise<Response | null> => {
      setWriteError(null);
      try {
        const res = await run();
        if (res.ok) return res;
        setWriteError(
          await readApiError(res, `${what} did not save. Nothing was changed.`),
        );
        return null;
      } catch (err) {
        console.error("[ProjectTasksClient]", what, err);
        setWriteError(loadFailureMessage(err, what));
        return null;
      }
    },
    [],
  );

  /**
   * A board read that fails has to say so.
   *
   * This used to handle exactly two answers, ok and 404, and fall off the end
   * for everything else: a 500 left board null and needsSetup false, which
   * reaches `if (!board) return null` below and renders the project's Tasks
   * tab as nothing at all. A thrown fetch was worse. There was no catch, so
   * the rejection escaped, setLoading(false) never ran, and the tab sat on
   * "Loading..." for as long as the producer was willing to watch it.
   */
  const fetchBoard = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch(`/api/production/tasks/boards/${project.id}`);
      if (res.status === 404) {
        setNeedsSetup(true);
        return;
      }
      if (!res.ok) {
        setLoadError(
          await readApiError(res, "This task board could not be loaded."),
        );
        return;
      }

      const data = (await res.json()) as TaskBoardResponse;
      if (isSetupNeededTaskBoard(data)) {
        setBoard(null);
        setNeedsSetup(true);
        setSelectedTask(null);
        return;
      }

      setBoard(data);
      setNeedsSetup(false);
      // Refresh the selection the producer has now, not the one that was open
      // when this request started.
      setSelectedTask((current) => current
        ? data.tasks.find((task) => task.id === current.id) ?? null
        : null,
      );
    } catch (err) {
      console.error("[ProjectTasksClient] fetchBoard failed", err);
      setLoadError(loadFailureMessage(err, "this task board"));
    } finally {
      setLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    fetchBoard();
    fetch("/api/app/users")
      .then((r) => (r.ok ? r.json() : []))
      .then(setUsers);
  }, [fetchBoard]);

  useEffect(() => {
    const heading = taskDetailHeading.current;
    heading?.focus();
    if (heading && window.matchMedia("(max-width: 767px)").matches) {
      heading.scrollIntoView({ block: "center" });
    }
  }, [selectedTask?.id]);

  async function handleSetupBoard() {
    setCreating(true);
    // The button's own label was the only feedback here. On a refusal it
    // changed back from "Setting up..." to "Set Up Task Board" and the
    // producer's next move was to press it again.
    const res = await attempt("This task board", () =>
      fetch(`/api/production/tasks/boards/${project.id}`, { method: "POST" }),
    );
    if (res) {
      const data = await res.json();
      setBoard(data);
      setNeedsSetup(false);
    }
    setCreating(false);
  }

  async function handleUpdateTask(
    taskId: string,
    data: Record<string, unknown>,
  ) {
    const res = await attempt("That change", () =>
      fetch(`/api/production/tasks/boards/${project.id}/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    );
    if (res) fetchBoard();
  }

  async function handleDeleteTask(taskId: string) {
    if (!(await confirm({ message: "Delete this task?", destructive: true })))
      return;
    const res = await attempt("That task", () =>
      fetch(`/api/production/tasks/boards/${project.id}/tasks/${taskId}`, {
        method: "DELETE",
      }),
    );
    if (res) {
      setSelectedTask(null);
      fetchBoard();
    }
  }

  async function handleCreateTask() {
    if (taskCreatePending.current || !newTaskTitle.trim()) return;
    taskCreatePending.current = true;
    setCreatingTask(true);
    try {
      const res = await attempt("That task", () =>
        fetch(`/api/production/tasks/boards/${project.id}/tasks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: newTaskTitle.trim() }),
        }),
      );
      if (res) {
        setNewTaskTitle("");
        setShowNewTask(false);
        fetchBoard();
      }
    } finally {
      taskCreatePending.current = false;
      setCreatingTask(false);
    }
  }

  async function handleAddChecklist(taskId: string, text: string) {
    const itemText = text.trim();
    if (!itemText || checklistPending.current.has(taskId)) return;
    checklistPending.current.add(taskId);
    setChecklistSaves((current) => ({ ...current, [taskId]: "saving" }));
    try {
      const res = await attempt("That checklist item", () =>
        fetch(
          `/api/production/tasks/boards/${project.id}/tasks/${taskId}/checklist`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: itemText }),
          },
        ),
      );
      if (res) {
        setChecklistDrafts((current) =>
          current[taskId]?.trim() === itemText ? { ...current, [taskId]: "" } : current,
        );
        setChecklistSaves((current) => ({ ...current, [taskId]: "saved" }));
        fetchBoard();
      } else {
        setChecklistSaves((current) => ({ ...current, [taskId]: "failed" }));
      }
    } finally {
      checklistPending.current.delete(taskId);
    }
  }

  async function handleToggleChecklist(
    taskId: string,
    itemId: string,
    completed: boolean,
  ) {
    const res = await attempt("That checklist item", () =>
      fetch(
        `/api/production/tasks/boards/${project.id}/tasks/${taskId}/checklist/${itemId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ completed }),
        },
      ),
    );
    if (res) fetchBoard();
  }

  async function handleDeleteChecklist(taskId: string, itemId: string) {
    const res = await attempt("That checklist item", () =>
      fetch(
        `/api/production/tasks/boards/${project.id}/tasks/${taskId}/checklist/${itemId}`,
        { method: "DELETE" },
      ),
    );
    if (res) fetchBoard();
  }

  async function handleSaveNotes(taskId: string, text: string) {
    if (notesPending.current.has(taskId)) return;
    const confirmed = board?.tasks.find((task) => task.id === taskId)?.notes ?? "";
    if (text.trim() === confirmed.trim()) return;

    notesPending.current.add(taskId);
    setNotesSaves((current) => ({ ...current, [taskId]: "saving" }));
    try {
      const res = await attempt("These task notes", () =>
        fetch(`/api/production/tasks/boards/${project.id}/tasks/${taskId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: text }),
        }),
      );
      if (res) {
        const saved = await res.json() as TaskItem;
        setBoard((current) => current ? {
          ...current,
          tasks: current.tasks.map((task) => task.id === taskId
            ? { ...task, notes: saved.notes }
            : task),
        } : current);
        setSelectedTask((current) => current?.id === taskId
          ? { ...current, notes: saved.notes }
          : current);
        setNotesDrafts((current) => {
          if (current[taskId] !== text) return current;
          const next = { ...current };
          delete next[taskId];
          return next;
        });
        setNotesSaves((current) => ({ ...current, [taskId]: "saved" }));
      } else {
        setNotesSaves((current) => ({ ...current, [taskId]: "failed" }));
      }
    } catch (err) {
      setWriteError(loadFailureMessage(err, "these task notes"));
      setNotesSaves((current) => ({ ...current, [taskId]: "failed" }));
    } finally {
      notesPending.current.delete(taskId);
    }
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
    "bg-black/60 border border-card-border text-white text-sm px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors w-full";
  const labelClasses =
    "text-[10px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)]";

  if (loading) {
    return <div className="p-6 text-center text-muted text-sm">Loading...</div>;
  }

  if (needsSetup) {
    return (
      <AdminPaperPage width="wide">
      <div className="p-6 text-center space-y-4">
        <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {project.title}: Tasks
        </h1>
        <p className="mx-auto max-w-lg text-muted text-sm leading-relaxed">
          Create an empty task board for this project. Start with one action
          that needs to happen, then add an owner, due date, and checklist when
          you need them.
        </p>
        {writeError && (
          <p
            role="alert"
            className="mx-auto max-w-md border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-left text-xs leading-relaxed text-red-300"
          >
            {writeError}
          </p>
        )}
        {isProjectClosed ? (
          <p className="mx-auto max-w-md text-muted text-xs leading-relaxed">
            This job is closed. Reopen it to set up a task board.
          </p>
        ) : (
          <button
            onClick={handleSetupBoard}
            disabled={creating}
            className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-4 py-2 rounded hover:bg-white transition-colors disabled:opacity-50"
          >
            {creating ? "Setting up..." : "Set Up Task Board"}
          </button>
        )}
      </div>
      </AdminPaperPage>
    );
  }

  if (!board) {
    return (
      <AdminPaperPage width="wide">
      <div className="space-y-4 p-6">
        <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {project.title}: Tasks
        </h1>
        <LoadFailureNotice
          what="this task board"
          detail={loadError ?? undefined}
          onRetry={() => void fetchBoard()}
        />
        <p className="max-w-xl text-xs leading-relaxed text-muted">
          Nothing was written and nothing was lost. The board, its columns and
          its tasks are all read on this one request, so until it answers there
          is nothing here to show. The same tasks also appear on the
          cross-project list.
        </p>
        <Link
          href="/app/production/tasks"
          className="inline-block text-[10px] uppercase tracking-widest text-steel hover:underline"
        >
          All tasks
        </Link>
      </div>
      </AdminPaperPage>
    );
  }

  const columns = board.columns as string[];
  const groupedTasks: Record<string, TaskItem[]> = {};
  for (const col of columns) {
    groupedTasks[col] = board.tasks.filter((t) => t.status === col);
  }

  function toggleGroup(group: string) {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }

  return (
    <AdminPaperPage width="wide">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href={`/app/production/projects/${project.id}`}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors"
          >
            ← {project.title}
          </Link>
          <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)] mt-1">
            Task Board
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
            {board.tasks.length} tasks
          </span>
          {!isProjectClosed && (
            <button
              onClick={() => setShowNewTask(true)}
              className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors"
            >
              + New Task
            </button>
          )}
        </div>
      </div>
      <p className="max-w-2xl text-sm leading-relaxed text-muted">
        Name the next action, then select the task to add an owner, due date,
        checklist, and notes. A title is enough to start.
      </p>

      {loadError && (
        <LoadFailureNotice
          what="the latest task board"
          detail={loadError}
          onRetry={() => void fetchBoard()}
        />
      )}

      {/* A refused write leaves the board showing exactly what it showed
          before, so this strip is the only thing that separates "nothing
          happened" from "nothing was allowed to happen". */}
      {writeError && (
        <p
          role="alert"
          className="border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-xs leading-relaxed text-red-300"
        >
          {writeError}
        </p>
      )}

      {/* New Task Inline */}
      {!isProjectClosed && showNewTask && (
        <div className="dashboard-card">
          <div className="dashboard-card-body">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                <label htmlFor="project-task-title" className={labelClasses}>
                  Task title (required)
                </label>
                <input
                  id="project-task-title"
                  aria-label="Task title..."
                  type="text"
                  value={newTaskTitle}
                  readOnly={creatingTask}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Task title..."
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    handleCreateTask();
                  }}
                  autoFocus
                />
              </div>
              <button
                onClick={handleCreateTask}
                disabled={creatingTask || !newTaskTitle.trim()}
                className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors disabled:opacity-50"
              >
                {creatingTask ? "Adding..." : "Add"}
              </button>
              <button
                disabled={creatingTask}
                onClick={() => {
                  setShowNewTask(false);
                  setNewTaskTitle("");
                }}
                className="text-[10px] uppercase tracking-widest text-muted hover:text-white px-2 py-1.5 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Board: List + Detail */}
      <div className="flex flex-col md:min-h-[500px] md:flex-row gap-0 dashboard-card overflow-hidden">
        {/* Left: Task list by column */}
        <div id="project-task-list" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto md:border-r border-card-border">
          {columns.map((col) => {
            const colTasks = groupedTasks[col] || [];
            const collapsed = collapsedGroups.has(col);

            return (
              <div key={col}>
                <button
                  ref={col === columns[0] ? taskListStart : undefined}
                  onClick={() => toggleGroup(col)}
                  className="w-full px-4 py-1.5 bg-black/40 border-b border-card-border/50 text-left flex items-center gap-2"
                >
                  <span className="text-muted text-[10px]">
                    {collapsed ? "▶" : "▼"}
                  </span>
                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    {col}
                  </span>
                  <span className="text-[10px] text-muted">
                    ({colTasks.length})
                  </span>
                </button>

                {!collapsed &&
                  colTasks.map((task) => {
                    const due = formatDueDate(task.dueDate);
                    const isSelected = selectedTask?.id === task.id;

                    return (
                      <div
                        key={task.id}
                        onClick={() => setSelectedTask(task)}
                        className={`flex flex-wrap md:flex-nowrap items-center gap-3 px-4 py-2.5 border-b border-card-border/30 cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-white/5 border-l-2 border-l-steel"
                            : "hover:bg-white/[0.02] border-l-2 border-l-transparent"
                        }`}
                      >
                        <button
                          aria-label={`Mark ${task.title} ${task.status === "Done" ? "to do" : "done"}`}
                          aria-pressed={task.status === "Done"}
                          disabled={isProjectClosed}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUpdateTask(task.id, {
                              status: task.status === "Done" ? "To Do" : "Done",
                            });
                          }}
                          className={`w-3.5 h-3.5 rounded-sm border flex-shrink-0 flex items-center justify-center ${
                            task.status === "Done"
                              ? "border-green-600 bg-green-600/20 text-green-400"
                              : "border-card-border hover:border-steel"
                          } disabled:cursor-not-allowed disabled:opacity-60`}
                        >
                          {task.status === "Done" && (
                            <span className="text-[8px]">✓</span>
                          )}
                        </button>

                        <div className="flex-1 min-w-0">
                          <button
                            type="button"
                            aria-label={`Open task: ${task.title}`}
                            aria-pressed={isSelected}
                            className={`w-full text-left text-sm break-words focus-visible:outline focus-visible:outline-1 focus-visible:outline-steel ${
                              task.status === "Done"
                                ? "text-muted line-through"
                                : "text-white"
                            }`}
                          >
                            {task.title}
                          </button>
                        </div>

                        <div className="flex basis-full flex-wrap items-center gap-1.5 pl-6 md:basis-auto md:flex-nowrap md:pl-0 md:flex-shrink-0">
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
                            <div className="w-5 h-5 rounded-full bg-blue-800 text-[8px] flex items-center justify-center text-white">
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
        </div>

        {/* Right: Detail panel */}
        {selectedTask ? (
          <div className="w-full md:w-80 md:shrink-0 overflow-y-auto border-t md:border-t-0 border-card-border p-5 space-y-5">
            <a
              href="#project-task-list"
              onClick={(event) => {
                event.preventDefault();
                taskListStart.current?.focus({ preventScroll: true });
                taskListStart.current?.scrollIntoView({ block: "center" });
              }}
              className="inline-block py-2 text-xs text-muted underline underline-offset-4 md:hidden"
            >
              ← Task list
            </a>
            <div className="flex items-start justify-between gap-2">
              <h2
                ref={taskDetailHeading}
                id="project-task-details"
                tabIndex={-1}
                className="text-sm font-semibold text-white leading-tight focus-visible:outline focus-visible:outline-1 focus-visible:outline-steel"
              >
                {selectedTask.title}
              </h2>
              {!isProjectClosed && (
                <button
                  onClick={() => handleDeleteTask(selectedTask.id)}
                  className="text-muted hover:text-red-400 text-xs flex-shrink-0"
                >
                  Delete
                </button>
              )}
            </div>

            <p className="text-xs leading-relaxed text-muted">
              Changes to these fields save automatically. The assignee and
              due date can stay empty until you have decided.
            </p>

            <div className="grid grid-cols-[80px_1fr] gap-y-3 gap-x-3">
              <label htmlFor="project-task-status" className={labelClasses}>Status</label>
              <select
                id="project-task-status"
                value={selectedTask.status}
                disabled={isProjectClosed}
                onChange={(e) =>
                  handleUpdateTask(selectedTask.id, { status: e.target.value })
                }
                className={selectClasses}
              >
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <label htmlFor="project-task-assignee" className={labelClasses}>Assignee</label>
              <select
                id="project-task-assignee"
                value={selectedTask.assigneeId || ""}
                disabled={isProjectClosed}
                onChange={(e) =>
                  handleUpdateTask(selectedTask.id, {
                    assigneeId: e.target.value || null,
                  })
                }
                className={selectClasses}
              >
                <option value="">Unassigned</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>

              <label htmlFor="project-task-due-date" className={labelClasses}>Due Date</label>
              <input
                id="project-task-due-date"
                type="date"
                value={
                  selectedTask.dueDate ? selectedTask.dueDate.split("T")[0] : ""
                }
                disabled={isProjectClosed}
                onChange={(e) =>
                  handleUpdateTask(selectedTask.id, {
                    dueDate: e.target.value || null,
                  })
                }
                className={selectClasses}
              />

              <label htmlFor="project-task-priority" className={labelClasses}>Priority</label>
              <select
                id="project-task-priority"
                value={selectedTask.priority}
                disabled={isProjectClosed}
                onChange={(e) =>
                  handleUpdateTask(selectedTask.id, {
                    priority: e.target.value,
                  })
                }
                className={selectClasses}
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <label htmlFor="project-task-department" className={labelClasses}>Department</label>
              <select
                id="project-task-department"
                value={selectedTask.department || ""}
                disabled={isProjectClosed}
                onChange={(e) =>
                  handleUpdateTask(selectedTask.id, {
                    department: e.target.value || null,
                  })
                }
                className={selectClasses}
              >
                <option value="">None</option>
                {TASK_DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <label htmlFor="project-task-category" className={labelClasses}>Category</label>
              <select
                id="project-task-category"
                value={selectedTask.category || ""}
                disabled={isProjectClosed}
                onChange={(e) =>
                  handleUpdateTask(selectedTask.id, {
                    category: e.target.value || null,
                  })
                }
                className={selectClasses}
              >
                <option value="">None</option>
                {TASK_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="border-t border-card-border" />

            {/* Checklist */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className={labelClasses}>Checklist</span>
                {selectedTask.checklist.length > 0 && (
                  <span className="text-[10px] text-muted">
                    {selectedTask.checklist.filter((c) => c.completed).length} /{" "}
                    {selectedTask.checklist.length}
                  </span>
                )}
              </div>

              {selectedTask.checklist.length > 0 && (
                <progress
                  aria-label="Checklist completion"
                  className="mb-3 h-1 w-full overflow-hidden rounded accent-green-600 [&::-webkit-progress-bar]:rounded [&::-webkit-progress-bar]:bg-card-border/30 [&::-webkit-progress-value]:rounded [&::-webkit-progress-value]:bg-green-600 [&::-moz-progress-bar]:rounded [&::-moz-progress-bar]:bg-green-600"
                  max={selectedTask.checklist.length}
                  value={
                    selectedTask.checklist.filter((c) => c.completed).length
                  }
                />
              )}

              <div className="space-y-1">
                {selectedTask.checklist.map((item) => (
                  <div key={item.id} className="flex items-center gap-2 group">
                    {isProjectClosed ? (
                      <span
                        aria-hidden
                        className={`text-xs ${item.completed ? "text-green-400" : "text-muted"}`}
                      >
                        {item.completed ? "☑" : "☐"}
                      </span>
                    ) : (
                      <button
                        onClick={() =>
                          handleToggleChecklist(
                            selectedTask.id,
                            item.id,
                            !item.completed,
                          )
                        }
                        aria-label={
                          item.completed
                            ? "Mark checklist item incomplete"
                            : "Mark checklist item complete"
                        }
                        className={`text-xs ${item.completed ? "text-green-400" : "text-muted"}`}
                      >
                        {item.completed ? "☑" : "☐"}
                      </button>
                    )}
                    <span
                      className={`text-sm flex-1 ${item.completed ? "text-muted line-through" : "text-white"}`}
                    >
                      {item.text}
                    </span>
                    {!isProjectClosed && (
                      <button
                        onClick={() =>
                          handleDeleteChecklist(selectedTask.id, item.id)
                        }
                        aria-label="Delete checklist item"
                        className="text-muted hover:text-red-400 text-xs opacity-0 group-hover:opacity-100"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {!isProjectClosed && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddChecklist(selectedTask.id, checklistDrafts[selectedTask.id] ?? "");
                }}
                className="mt-2"
              >
                <input
                  aria-label="Add checklist item..."
                  type="text"
                  value={checklistDrafts[selectedTask.id] ?? ""}
                  readOnly={checklistSaves[selectedTask.id] === "saving"}
                  onChange={(e) => {
                    const value = e.target.value;
                    setChecklistDrafts((current) => ({ ...current, [selectedTask.id]: value }));
                    setChecklistSaves((current) => ({ ...current, [selectedTask.id]: "idle" }));
                  }}
                  placeholder="Add checklist item..."
                  className="w-full bg-transparent border-b border-card-border/50 text-sm text-white py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel placeholder:text-muted/30"
                />
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  Break this task into small steps. Add one item at a time.
                </p>
                <button
                  type="submit"
                  disabled={checklistSaves[selectedTask.id] === "saving" || !checklistDrafts[selectedTask.id]?.trim()}
                  className="mt-2 min-h-10 border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-white transition-colors hover:border-steel disabled:opacity-50"
                >
                  {checklistSaves[selectedTask.id] === "saving" ? "Adding..." : "Add item"}
                </button>
                {checklistSaves[selectedTask.id] === "failed" && (
                  <p role="status" className="mt-2 text-xs leading-relaxed text-red-300">
                    Could not confirm this item was saved. Your text is still
                    here. Use Add item to retry.
                  </p>
                )}
                {checklistSaves[selectedTask.id] === "saved" && (
                  <p role="status" className="mt-2 text-xs text-muted">Checklist item added.</p>
                )}
              </form>
              )}
            </div>

            <div className="border-t border-card-border" />

            {/* Notes */}
            <div>
              <label htmlFor="project-task-notes" className={labelClasses}>Notes</label>
              <p id="project-task-notes-help" className="mt-1 text-xs leading-relaxed text-muted">
                Add the context someone needs to do this task. Notes save when
                you leave the box.
              </p>
              <textarea
                id="project-task-notes"
                aria-label="Add notes..."
                aria-describedby="project-task-notes-help"
                value={notesDrafts[selectedTask.id] ?? selectedTask.notes ?? ""}
                readOnly={isProjectClosed || notesSaves[selectedTask.id] === "saving"}
                onChange={(e) => {
                  const value = e.target.value;
                  setNotesDrafts((current) => ({ ...current, [selectedTask.id]: value }));
                  setNotesSaves((current) => ({ ...current, [selectedTask.id]: "idle" }));
                }}
                onBlur={(e) =>
                  handleSaveNotes(selectedTask.id, e.target.value)
                }
                placeholder="Add notes..."
                rows={4}
                className="w-full bg-black/40 border border-card-border text-sm text-white p-2 mt-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel resize-none placeholder:text-muted/30"
              />
              {notesSaves[selectedTask.id] === "saving" && (
                <p role="status" className="mt-2 text-xs text-muted">Saving notes...</p>
              )}
              {notesSaves[selectedTask.id] === "saved" && (
                <p role="status" className="mt-2 text-xs text-muted">Notes saved.</p>
              )}
              {notesSaves[selectedTask.id] === "failed" && (
                <div className="mt-2 space-y-2">
                  <p role="status" className="text-xs leading-relaxed text-red-300">
                    Could not confirm these notes were saved. Your draft is
                    still here, including when you open another task.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSaveNotes(selectedTask.id, notesDrafts[selectedTask.id] ?? selectedTask.notes ?? "")}
                    className="min-h-10 border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-white hover:border-steel"
                  >
                    Retry notes save
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full md:w-80 md:shrink-0 flex items-center justify-center border-t md:border-t-0 border-card-border p-5 text-muted text-sm">
            {board.tasks.length === 0
              ? "Use New Task to add the first action for this project."
              : "Select a task to add an owner, due date, checklist, and notes."}
          </div>
        )}
      </div>
      {ConfirmDialogEl}
    </AdminPaperPage>
  );
}
