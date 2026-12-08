"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import {
  drivePickerConfig,
  isSafariBrowser,
  openDrivePicker,
} from "@/components/system/GoogleDrivePicker";
import { formatAdminDateTime } from "@/lib/dates";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

const API = "/api/admin/integrations/google-sheets";
const GOOGLE_OAUTH_START = "/api/admin/integrations/mcp/google/oauth/start";

type Target = "contacts" | "crew" | "vendors" | "clients" | "budget_lines";

const TARGET_LABELS: Record<Target, string> = {
  contacts: "Contacts (People)",
  crew: "Crew",
  vendors: "Vendors",
  clients: "Clients",
  budget_lines: "A project's budget lines",
};

interface Workbook {
  spreadsheetId: string;
  spreadsheetUrl: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  tabRowCounts: Record<string, number>;
}

interface Status {
  configured: boolean;
  connected: boolean;
  workbook: Workbook | null;
  projects: Array<{ id: string; name: string }>;
  targets: Array<{ target: Target; fields: Array<{ key: string; label: string; required: boolean }> }>;
}

interface Preview {
  spreadsheetId: string;
  spreadsheetTitle: string;
  tabs: string[];
  tab: string;
  headers: string[];
  previewRows: string[][];
  rowCount: number;
  mapping: Record<string, number | null>;
}

type RowPlan = {
  line: number;
  status: "ready" | "invalid" | "duplicate";
  label: string | null;
  reason?: string;
};

interface Plan {
  rows: RowPlan[];
  rowsTruncated: boolean;
  ready: number;
  invalid: number;
  duplicate: number;
}

interface CommitResult {
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
}

async function postJson<T>(url: string, body: unknown, fallback: string): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new ApiMessageError(await readApiError(res, fallback));
  return (await res.json()) as T;
}

async function fetchStatus(): Promise<{ status: Status } | { error: string }> {
  try {
    const res = await fetch(API);
    if (!res.ok) throw new ApiMessageError(await readApiError(res, "Google Sheets could not be loaded."));
    return { status: (await res.json()) as Status };
  } catch (e) {
    // failure-honesty: silent because the caller renders this message in the card's role="alert" line
    return { error: displayErrorMessage(e, "Google Sheets could not be loaded.") };
  }
}

const buttonClass =
  "rounded border border-card-border px-3 py-1 text-xs text-steel hover:bg-card-border/40 disabled:opacity-50";
const inputClass =
  "mt-1 w-full rounded border border-card-border bg-card px-2 py-1 text-sm text-steel";
const labelClass = "block text-xs font-medium text-muted";

/**
 * Google Sheets on the Integrations page: the live workspace workbook, a
 * project budget sheet, and imports from a sheet. Every call goes to the
 * admin routes under /api/admin/integrations/google-sheets, except the
 * budget sheet, which is the project budget's own "Open in Google Sheets".
 */
const noopSubscribe = () => () => {};

export function GoogleSheetsCard() {
  // Google's file chooser cannot read the Google sign in from inside Safari,
  // so selected-file imports direct Safari users to a supported browser.
  const safari = useSyncExternalStore(
    noopSubscribe,
    () => isSafariBrowser(navigator.userAgent),
    () => false,
  );
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const [budgetProjectId, setBudgetProjectId] = useState("");

  const [target, setTarget] = useState<Target>("contacts");
  const [importProjectId, setImportProjectId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [plan, setPlan] = useState<Plan | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);

  const load = useCallback(async () => {
    const result = await fetchStatus();
    if ("status" in result) setStatus(result.status);
    else setError(result.error);
  }, []);

  useEffect(() => {
    let alive = true;
    fetchStatus().then((result) => {
      if (!alive) return;
      if ("status" in result) setStatus(result.status);
      else setError(result.error);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function run(key: string, action: () => Promise<void>, fallback: string) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(displayErrorMessage(e, fallback));
    } finally {
      setBusy(null);
    }
  }

  const createWorkbook = () =>
    run("create", async () => {
      await postJson(`${API}/workbook`, {}, "The workbook could not be created.");
      setNotice("Workbook created in your Google Drive.");
      await load();
    }, "The workbook could not be created.");

  const syncNow = () =>
    run("sync", async () => {
      const body = await postJson<{ written: string[] }>(`${API}/sync`, {}, "The workbook could not be synced.");
      setNotice(
        body.written.length
          ? `Updated ${body.written.length} ${body.written.length === 1 ? "tab" : "tabs"}.`
          : "Already up to date.",
      );
      await load();
    }, "The workbook could not be synced.");

  async function stopSyncing() {
    const approved = await confirm({
      title: "Stop syncing the workbook?",
      message:
        "Production Engine will stop updating the workbook and forget which spreadsheet it was. The spreadsheet stays in your Google Drive exactly as it is.",
      confirmLabel: "Stop syncing",
      destructive: true,
    });
    if (!approved) return;
    await run("disconnect", async () => {
      const res = await fetch(API, { method: "DELETE" });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The workbook could not be disconnected."));
      setNotice("Syncing stopped. The spreadsheet is still in your Google Drive.");
      await load();
    }, "The workbook could not be disconnected.");
  }

  const openBudgetSheet = () =>
    run("budget", async () => {
      const body = await postJson<{ url: string }>(
        `/api/production/projects/${encodeURIComponent(budgetProjectId)}/budget/sheets`,
        { action: "open" },
        "The budget could not be opened in Google Sheets.",
      );
      window.open(body.url, "_blank", "noopener,noreferrer");
      setNotice("Budget sheet created in your Google Drive.");
    }, "The budget could not be opened in Google Sheets.");

  function resetImport() {
    setPreview(null);
    setPlan(null);
    setResult(null);
    setMapping({});
  }

  const openSheet = (spreadsheet: string, tab: string | null) =>
    run("preview", async () => {
      const body = await postJson<Preview>(
        `${API}/import/preview`,
        { spreadsheet, tab, target },
        "The spreadsheet could not be read.",
      );
      setPreview(body);
      setMapping(body.mapping);
      setPlan(null);
      setResult(null);
    }, "The spreadsheet could not be read.");

  async function chooseFromDrive() {
    setError("");
    try {
      const picked = await openDrivePicker({ spreadsheet: true });
      if (picked[0]) {
        await openSheet(picked[0].id, null);
      }
    } catch (e) {
      setError(displayErrorMessage(e, "Google Drive could not be opened. Try the file chooser in Chrome or Firefox."));
    }
  }

  const importBody = (commit: boolean) => ({
    spreadsheetId: preview?.spreadsheetId,
    tab: preview?.tab,
    target,
    mapping,
    projectId: target === "budget_lines" ? importProjectId || null : null,
    commit,
  });

  const checkRows = () =>
    run("dry-run", async () => {
      const body = await postJson<{ plan: Plan }>(`${API}/import`, importBody(false), "The rows could not be checked.");
      setPlan(body.plan);
      setResult(null);
    }, "The rows could not be checked.");

  const commitImport = () =>
    run("commit", async () => {
      const body = await postJson<CommitResult & { plan: Plan }>(`${API}/import`, importBody(true), "The import could not be finished.");
      setResult(body);
      setPlan(body.plan);
      setNotice(
        `Import finished: ${body.created} added, ${body.updated} updated, ${body.skipped} skipped${body.failed ? `, ${body.failed} failed` : ""}.`,
      );
      await load();
    }, "The import could not be finished.");

  const fields = status?.targets.find((t) => t.target === target)?.fields ?? [];
  const ready = Boolean(status?.configured && status.connected);

  return (
    <section id="google-sheets" className="mt-3 scroll-mt-24 rounded-lg border border-card-border bg-card px-4 py-3" aria-labelledby="google-sheets-heading">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
        <h2 id="google-sheets-heading" className="font-heading text-base text-steel">Google Sheets</h2>
        <p className="text-xs text-muted">Live workbook, budget sheets and imports. Production Engine wins on each sync.</p>
      </div>

      {error && <p role="alert" className="mb-2 text-xs text-red-700">{error}</p>}
      {notice && <p role="status" className="mb-2 text-xs text-emerald-700">{notice}</p>}

      {!status ? (
        !error && <p className="text-sm text-muted">Loading Google Sheets...</p>
      ) : !status.configured ? (
        <p className="text-sm text-muted">
          Google Sheets isn&apos;t set up on this server yet. Ask your Production Engine administrator to add the Google sign-in settings.
        </p>
      ) : !status.connected ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted">
            Connect Google and allow access to the files you use with Production Engine to use Google Sheets.
          </p>
          <a href={GOOGLE_OAUTH_START} className={buttonClass}>Connect Google</a>
        </div>
      ) : null}

      {status && ready && (
        <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
          <details className="open:basis-full">
            <summary className="cursor-pointer text-xs text-steel">Live workbook</summary>
            {!status.workbook ? (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <p className="text-sm text-muted">
                  Creates &quot;Production Engine: your workspace&quot; in your Google Drive and keeps it current every 15 minutes.
                </p>
                <button type="button" onClick={() => void createWorkbook()} disabled={busy !== null} className={buttonClass}>
                  {busy === "create" ? "Creating workbook..." : "Create workbook"}
                </button>
              </div>
            ) : (
              <div className="mt-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <a href={status.workbook.spreadsheetUrl} target="_blank" rel="noopener noreferrer" className={buttonClass}>
                    Open workbook
                  </a>
                  <button type="button" onClick={() => void syncNow()} disabled={busy !== null} className={buttonClass}>
                    {busy === "sync" ? "Syncing..." : "Sync now"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void stopSyncing()}
                    disabled={busy !== null}
                    className="rounded border border-[#7e2f2f]/50 px-3 py-1 text-xs font-medium text-[#7e2f2f] hover:bg-[#f3e4df] disabled:opacity-50"
                  >
                    Stop syncing
                  </button>
                </div>
                <p className="text-xs text-muted">
                  Last synced: {status.workbook.lastSyncedAt ? formatAdminDateTime(status.workbook.lastSyncedAt) : "not yet"}
                </p>
                {status.workbook.lastError && (
                  <p className="text-xs text-red-700">Last sync failed: {status.workbook.lastError}</p>
                )}
                {Object.keys(status.workbook.tabRowCounts).length > 0 && (
                  <table className="w-full max-w-md text-left text-sm">
                    <thead>
                      <tr className="text-xs text-muted">
                        <th className="py-1 font-normal">Tab</th>
                        <th className="py-1 text-right font-normal">Rows</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(status.workbook.tabRowCounts).map(([tab, count]) => (
                        <tr key={tab} className="border-t border-card-border">
                          <td className="py-1 text-steel">{tab}</td>
                          <td className="py-1 text-right tabular-nums text-steel">{count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </details>

          <details className="open:basis-full">
            <summary className="cursor-pointer text-xs text-steel">Project budget sheet</summary>
            <p className="mt-1 text-xs text-muted">
              One project&apos;s budget in the AICP layout, with line and category totals as formulas. Contingency and fee rows are included for workspace administrators only.
            </p>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label className="min-w-64">
                <span className={labelClass}>Project</span>
                <select value={budgetProjectId} onChange={(e) => setBudgetProjectId(e.target.value)} className={inputClass}>
                  <option value="">Choose a project</option>
                  {status.projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={() => void openBudgetSheet()} disabled={busy !== null || !budgetProjectId} className={buttonClass}>
                {busy === "budget" ? "Creating sheet..." : "Open budget in Google Sheets"}
              </button>
            </div>
          </details>

          <details className="open:basis-full">
            <summary className="cursor-pointer text-xs text-steel">Import from a sheet</summary>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              <label>
                <span className={labelClass}>Import into</span>
                <select
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value as Target);
                    resetImport();
                  }}
                  className={inputClass}
                >
                  {(Object.keys(TARGET_LABELS) as Target[]).map((t) => (
                    <option key={t} value={t}>{TARGET_LABELS[t]}</option>
                  ))}
                </select>
              </label>
              {target === "budget_lines" && (
                <label>
                  <span className={labelClass}>Project the lines are added to</span>
                  <select value={importProjectId} onChange={(e) => setImportProjectId(e.target.value)} className={inputClass}>
                    <option value="">Choose a project</option>
                    {status.projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <p className="mt-2 text-xs text-muted">
              Choose a spreadsheet to grant access to that file. Pasted links do not grant access.
              {safari && " In Safari, open this page in Chrome or Firefox to use Google's file chooser."}
              {!drivePickerConfig() && " The file chooser is not configured. Ask your Production Engine administrator to enable it."}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {drivePickerConfig() && !safari && (
                <button type="button" onClick={() => void chooseFromDrive()} disabled={busy !== null} className={buttonClass}>
                  Choose from Google Drive
                </button>
              )}
            </div>

            {preview && (
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap items-end gap-3">
                  <p className="text-sm text-steel">
                    {preview.spreadsheetTitle}: {preview.rowCount} {preview.rowCount === 1 ? "row" : "rows"}
                  </p>
                  <label>
                    <span className={labelClass}>Tab</span>
                    <select value={preview.tab} onChange={(e) => void openSheet(preview.spreadsheetId, e.target.value)} className={inputClass}>
                      {preview.tabs.map((tab) => (
                        <option key={tab} value={tab}>{tab}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-muted">
                        {preview.headers.map((h, i) => (
                          <th key={i} className="py-1 pr-3 font-normal">{h || `Column ${i + 1}`}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.previewRows.map((row, r) => (
                        <tr key={r} className="border-t border-card-border">
                          {preview.headers.map((_, i) => (
                            <td key={i} className="py-1 pr-3 text-steel">{row[i] ?? ""}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid gap-2 sm:grid-cols-3">
                  {fields.map((field) => (
                    <label key={field.key}>
                      <span className={labelClass}>
                        {field.label}
                        {field.required ? " (required)" : ""}
                      </span>
                      <select
                        value={typeof mapping[field.key] === "number" ? String(mapping[field.key]) : ""}
                        onChange={(e) => {
                          setMapping({ ...mapping, [field.key]: e.target.value === "" ? null : Number(e.target.value) });
                          setPlan(null);
                        }}
                        className={inputClass}
                      >
                        <option value="">Don&apos;t import</option>
                        {preview.headers.map((h, i) => (
                          <option key={i} value={i}>{h || `Column ${i + 1}`}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void checkRows()} disabled={busy !== null} className={buttonClass}>
                    {busy === "dry-run" ? "Checking rows..." : "Check rows"}
                  </button>
                  {plan && plan.ready > 0 && !result && (
                    <button
                      type="button"
                      onClick={() => void commitImport()}
                      disabled={busy !== null || (target === "budget_lines" && !importProjectId)}
                      className={buttonClass}
                    >
                      {busy === "commit" ? "Importing..." : `Import ${plan.ready} ${plan.ready === 1 ? "row" : "rows"}`}
                    </button>
                  )}
                </div>

                {plan && (
                  <div>
                    <p className="text-sm text-steel">
                      {plan.ready} ready, {plan.duplicate} already present or repeated, {plan.invalid} with problems.
                    </p>
                    {plan.rows.some((row) => row.status !== "ready") && (
                      <ul className="mt-2 space-y-1 text-xs">
                        {plan.rows
                          .filter((row) => row.status !== "ready")
                          .map((row) => (
                            <li key={row.line} className={row.status === "invalid" ? "text-red-700" : "text-muted"}>
                              Row {row.line}{row.label ? ` (${row.label})` : ""}: {row.reason}
                            </li>
                          ))}
                      </ul>
                    )}
                    {plan.rowsTruncated && <p className="mt-1 text-xs text-muted">Only the first 200 rows are listed.</p>}
                  </div>
                )}
              </div>
            )}
          </details>
        </div>
      )}
      {ConfirmDialogEl}
    </section>
  );
}
