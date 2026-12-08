"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatCents } from "@/lib/money";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

/**
 * Sign in with Saturation (a normal OAuth sign-in on Saturation's own page)
 * and import a project's budget into a new Production Engine project. One-way: nothing is written
 * back to Saturation.
 */

type Status = {
  connected: boolean;
  workspaceName: string | null;
  connectedAt: string | null;
  importedCount: number;
  lastSyncedAt: string | null;
};

type SaturationProjectRow = {
  id: string;
  name: string;
  projectType: string | null;
  updatedAt: string;
  importedProjectId: string | null;
};

type UpdateResult = {
  projectId: string;
  actualsUpdated: number;
  linesAdded: number;
  /** Absent on results saved before locked baselines held new lines. */
  linesHeld?: number;
  estimatesDiffer: number;
  actualTotalCents: number | null;
};

export function updateSummary(value: UpdateResult) {
  const parts: string[] = [];
  parts.push(
    value.actualsUpdated === 0
      ? "Actuals already matched Saturation"
      : `${value.actualsUpdated} actual${value.actualsUpdated === 1 ? "" : "s"} updated`,
  );
  if (value.linesAdded > 0) {
    parts.push(`${value.linesAdded} new line${value.linesAdded === 1 ? "" : "s"} added`);
  }
  if (value.linesHeld) {
    parts.push(
      `${value.linesHeld} new line${value.linesHeld === 1 ? "" : "s"} not added because the accepted budget is locked`,
    );
  }
  const total = value.actualTotalCents != null ? ` Actual is now ${formatCents(value.actualTotalCents)}.` : "";
  return `${parts.join(", ")}.${total}`;
}

type ImportResult =
  | { status: "already_imported"; projectId: string }
  | {
      status: "imported";
      projectId: string;
      lineCount: number;
      skippedEmpty: number;
      uncategorized: number;
      estimateTotalCents: number;
      actualTotalCents: number | null;
      saturationTotalCents: number | null;
    };

const buttonClasses =
  "bg-steel text-black px-5 py-2.5 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]";
const quietButtonClasses =
  "rounded border border-card-border px-3 py-1 text-xs text-steel hover:bg-card-border/40 disabled:opacity-50";

const SIGN_IN_ERRORS: Record<string, string> = {
  cancelled: "The Saturation sign-in was cancelled.",
  expired: "The Saturation sign-in took too long. Sign in again.",
  failed: "Saturation did not finish the sign-in. Try again.",
  unavailable: "Saturation is not answering right now. Try again in a minute.",
};

export function importSummary(result: Extract<ImportResult, { status: "imported" }>) {
  const lines = `${result.lineCount} budget line${result.lineCount === 1 ? "" : "s"}`;
  const total = formatCents(result.estimateTotalCents);
  const actual =
    result.actualTotalCents != null ? `, ${formatCents(result.actualTotalCents)} actual` : "";
  return `Imported ${lines} worth ${total}${actual}.`;
}

export default function SaturationImport() {
  const [status, setStatus] = useState<Status | null>(null);
  const [projects, setProjects] = useState<SaturationProjectRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ name: string; value: ImportResult } | null>(null);
  const [updated, setUpdated] = useState<{ name: string; value: UpdateResult } | null>(null);

  const loadProjects = useCallback(async () => {
    const res = await fetch("/api/admin/integrations/saturation/projects");
    if (!res.ok) {
      throw new ApiMessageError(await readApiError(res, "Saturation projects could not load."));
    }
    setProjects(((await res.json()) as { projects: SaturationProjectRow[] }).projects);
  }, []);

  useEffect(() => {
    let cancelled = false;
    // The sign-in callback comes back with ?saturation=<result>.
    const signIn = new URLSearchParams(window.location.search).get("saturation");
    const signInError = signIn ? SIGN_IN_ERRORS[signIn] : undefined;
    (async () => {
      if (signInError) setError(signInError);
      try {
        const res = await fetch("/api/admin/integrations/saturation");
        if (!res.ok) {
          throw new ApiMessageError(await readApiError(res, "Saturation status could not load."));
        }
        const next = (await res.json()) as Status;
        if (cancelled) return;
        setStatus(next);
        if (next.connected) await loadProjects();
      } catch (err) {
        if (!cancelled) setError(displayErrorMessage(err, "Saturation status could not load."));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadProjects]);

  async function disconnect() {
    setBusy("disconnect");
    setError("");
    try {
      const res = await fetch("/api/admin/integrations/saturation", { method: "DELETE" });
      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, "Saturation could not disconnect."));
      }
      setStatus((await res.json()) as Status);
      setProjects(null);
      setResult(null);
    } catch (err) {
      setError(displayErrorMessage(err, "Saturation could not disconnect."));
    } finally {
      setBusy(null);
    }
  }

  async function importProject(project: SaturationProjectRow) {
    setBusy(project.id);
    setError("");
    setResult(null);
    setUpdated(null);
    try {
      const res = await fetch("/api/admin/integrations/saturation/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ saturationProjectId: project.id }),
      });
      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, "The import did not finish."));
      }
      const value = (await res.json()) as ImportResult;
      setResult({ name: project.name, value });
      setProjects((rows) =>
        rows?.map((row) =>
          row.id === project.id ? { ...row, importedProjectId: value.projectId } : row,
        ) ?? rows,
      );
    } catch (err) {
      setError(displayErrorMessage(err, "The import did not finish."));
    } finally {
      setBusy(null);
    }
  }

  async function updateProject(project: SaturationProjectRow) {
    setBusy(`update:${project.id}`);
    setError("");
    setResult(null);
    setUpdated(null);
    try {
      const res = await fetch("/api/admin/integrations/saturation/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ saturationProjectId: project.id, update: true }),
      });
      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, "The update did not finish."));
      }
      setUpdated({ name: project.name, value: (await res.json()) as UpdateResult });
    } catch (err) {
      setError(displayErrorMessage(err, "The update did not finish."));
    } finally {
      setBusy(null);
    }
  }

  const imported = result?.value.status === "imported" ? result.value : null;
  const mismatch =
    imported &&
    imported.saturationTotalCents != null &&
    imported.saturationTotalCents !== imported.estimateTotalCents;

  return (
    <section id="connect-saturation" className="mt-3 scroll-mt-24 rounded-lg border border-card-border bg-card px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="font-heading text-base text-steel">Saturation</h2>
        <p className="text-xs text-muted">Import a Saturation budget as a new project. Read only.</p>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-2 px-3 py-2 text-xs bg-red-400/10 border border-red-400/30 text-red-400"
        >
          {error}
        </div>
      )}

      {status && !status.connected && (
        <a href="/api/admin/integrations/saturation/oauth/start" className={`mt-2 inline-block ${buttonClasses}`}>
          Sign in with Saturation
        </a>
      )}

      {status?.connected && (
        <div className="mt-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-xs text-muted">
              Connected to <span className="text-steel">{status.workspaceName ?? "Saturation"}</span>
            </p>
            {status.importedCount > 0 && (
              <p className="text-xs text-muted">
                Nightly sync
                {status.lastSyncedAt
                  ? ` · last ${new Date(status.lastSyncedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                  : ""}
              </p>
            )}
            <button
              type="button"
              onClick={disconnect}
              disabled={busy !== null}
              className={`order-1 ml-auto ${quietButtonClasses}`}
            >
              {busy === "disconnect" ? "Disconnecting..." : "Disconnect"}
            </button>
            {/* The project list shares this line; opened, it moves past
                Disconnect and takes a full row. */}
            {projects === null ? (
              <p className="text-xs text-muted">Loading projects...</p>
            ) : projects.length === 0 ? (
              <p className="text-xs text-muted">No active projects.</p>
            ) : (
            <details className="open:order-2 open:basis-full">
            <summary className="cursor-pointer text-xs text-steel">Projects ({projects.length})</summary>
            <ul className="mt-2 divide-y divide-card-border border border-card-border">
              {projects.map((project) => (
                <li key={project.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-steel">{project.name}</p>
                    {project.projectType && (
                      <p className="text-xs text-muted">{project.projectType}</p>
                    )}
                  </div>
                  {project.importedProjectId ? (
                    <>
                      <button
                        type="button"
                        onClick={() => updateProject(project)}
                        disabled={busy !== null}
                        className={quietButtonClasses}
                      >
                        {busy === `update:${project.id}` ? "Updating..." : "Update from Saturation"}
                      </button>
                      <Link
                        href={`/app/projects/${project.importedProjectId}`}
                        className={quietButtonClasses}
                      >
                        Open in Production Engine
                      </Link>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => importProject(project)}
                      disabled={busy !== null}
                      className={buttonClasses}
                    >
                      {busy === project.id ? "Importing..." : "Import"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            </details>
            )}
          </div>

          {result && (
            <div className="px-4 py-3 text-sm border border-card-border">
              {result.value.status === "already_imported" ? (
                <p>
                  {result.name} was already imported.{" "}
                  <Link href={`/app/projects/${result.value.projectId}`} className="underline">
                    Open the project
                  </Link>
                </p>
              ) : (
                <>
                  <p>
                    {importSummary(result.value)}{" "}
                    <Link href={`/app/projects/${result.value.projectId}`} className="underline">
                      Open {result.name}
                    </Link>
                  </p>
                  {imported && imported.uncategorized > 0 && (
                    <p className="mt-2 text-chrome">
                      {imported.uncategorized} line{imported.uncategorized === 1 ? "" : "s"} did not
                      match a budget section, so {imported.uncategorized === 1 ? "it is" : "they are"}{" "}
                      under Insurance / Fees / Other. Move {imported.uncategorized === 1 ? "it" : "them"}{" "}
                      on the Budget tab. Each line&apos;s note names its Saturation account.
                    </p>
                  )}
                  {mismatch && imported && (
                    <p className="mt-2 text-red-400">
                      Saturation&apos;s budget total is{" "}
                      {formatCents(imported.saturationTotalCents!)}, so{" "}
                      {formatCents(
                        Math.abs(imported.saturationTotalCents! - imported.estimateTotalCents),
                      )}{" "}
                      did not come across. Check the budget against Saturation before you use it.
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {updated && (
            <div className="px-4 py-3 text-sm border border-card-border">
              <p>
                {updated.name}: {updateSummary(updated.value)}{" "}
                <Link href={`/app/projects/${updated.value.projectId}`} className="underline">
                  Open the project
                </Link>
              </p>
              {updated.value.estimatesDiffer > 0 && (
                <p className="mt-2 text-chrome">
                  {updated.value.estimatesDiffer} line{updated.value.estimatesDiffer === 1 ? "" : "s"}{" "}
                  {updated.value.estimatesDiffer === 1 ? "has" : "have"} a different estimate here than in
                  Saturation. Estimates are left as they are, so edits made here are kept.
                </p>
              )}
            </div>
          )}

        </div>
      )}
    </section>
  );
}
