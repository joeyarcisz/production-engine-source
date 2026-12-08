"use client";

import { useState, useEffect, useCallback } from "react";
import { formatAdminDate } from "@/lib/dates";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

interface ConnectionTool {
  toolName: string;
  enabled: boolean;
  authorityLevel: string;
}

interface Connection {
  id: string;
  name: string;
  slug: string;
  transport: string;
  serverUrl: string;
  authType: string;
  oauthProvider: string | null;
  status: string;
  lastError: string | null;
  lastConnectedAt: string | null;
  createdAt: string;
  tools: ConnectionTool[];
}

type Status =
  | "idle"
  | "loading"
  | "saving"
  | "testing"
  | "deleting"
  | "syncing";

interface SyncOutcome {
  fetched: number;
  created: number;
  filled: number;
  unchanged: number;
  skipped: number;
  failed: number;
}

/**
 * Vendor gallery: one-click OAuth connections. Keep this list in sync with the
 * server-side registry at lib/integrations/catalog.ts, which is what
 * app/api/admin/integrations/mcp/[id]/oauth/start resolves a slug against.
 * Adding a vendor here without a matching registry entry lands the user on a
 * 404 from that route.
 *
 * The path in this warning used to be lib/mcp-oauth-providers.ts, the donor's
 * name for the registry, which is not a file here. So the one instruction that
 * prevents the 404 named something nobody could open.
 *
 * Fixing the path did not fix the list. Two entries were still unresolvable
 * when it was finally read against the registry: "google" for Google Drive,
 * whose provider id is google_drive, and "x", which has no provider at all.
 * X is an owner-level blog cross-posting credential (see lib/social-copy.ts:
 * "tenant pressing 'Post to X' would publish to whoever owns X_ACCESS_TOKEN"),
 * so it is not a per-workspace connection and its tile is gone rather than
 * repointed. A comment cannot enforce this; see
 * tests/platform/settings-vendor-tiles-connect.test.ts.
 */
const OAUTH_VENDORS = [
  {
    // "google" until this line was read against the registry. There is no
    // provider by that id, so the start route resolved null and bounced the
    // producer to /app/system/integrations?result=not-found, a different
    // page, telling them something was missing, after they pressed Connect.
    id: "google_drive",
    displayName: "Google Drive",
    description:
      "Read scripts, treatments, brand books, and lockup docs from Drive",
    syncLabel: null,
  },
  {
    id: "google_calendar",
    displayName: "Google Calendar",
    description:
      "Mirror workspace shoot days to Calendar and surface scheduling conflicts",
    syncLabel: null,
  },
  {
    id: "google_people",
    displayName: "Google Contacts",
    description:
      "Sync clients, crew, and vendors from Google Contacts into your Persons list",
    syncLabel: "Sync contacts",
  },
  {
    id: "vimeo",
    displayName: "Vimeo",
    description:
      "Read videos, stats, and client review notes from your Vimeo account",
    syncLabel: null,
  },
  {
    id: "frameio",
    displayName: "Frame.io",
    description:
      "Read review links, client comments, and versions for your cuts",
    syncLabel: null,
  },
] as const;

/*
 * A ?mcp_oauth= flash map used to live here, mapping eight codes to messages.
 * Nothing has ever written that query parameter. The OAuth pair this card
 * links to redirects to /app/system/integrations instead: `?connected=<id>`
 * on success, `?integration=<id>&result=<cancelled|expired|failed|not-found>`
 * otherwise, and components/system/IntegrationsManager.tsx reads those there.
 * So every branch of the map was unreachable, including the one that told a
 * producer "hit Test to retry" and the one naming an X connection this card no
 * longer offers.
 *
 * Removed rather than repointed: which of the two integration surfaces a
 * producer should be using is a product question, and inventing a third
 * feedback path answers it by accident.
 */

/**
 * MCP integrations card.
 *
 * Two ways to add a connection, and they are not equally finished:
 *
 *   1. One-click OAuth for the vendors in lib/integrations/catalog.ts. Real:
 *      the callback stores tokens and flips status to "connected", and
 *      lib/integrations/assistant-tools.ts turns a connected Drive or Vimeo
 *      into tools the Assistant Producer can call.
 *
 *   2. Custom server by name + URL + optional bearer token. This writes the
 *      row and stops. Nothing probes it, nothing discovers its tools, and no
 *      caller reads them: @modelcontextprotocol/sdk is not a dependency here
 *      and no module wraps it, so there is nothing to probe with.
 *
 * The old version of this comment said "Connections probe on save; the catalog
 * of discovered tools surfaces in the AP chat automatically once status flips
 * to connected". None of that happens for a custom server, and the row it
 * creates has no path out of "disconnected", which is why the list now says so
 * on the row itself.
 */
export default function McpIntegrationsCard() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string>("");

  const [name, setName] = useState("");
  const [serverUrl, setServerUrl] = useState("");
  const [transport, setTransport] = useState<"http" | "sse">("http");
  const [authType, setAuthType] = useState<"none" | "bearer">("none");
  const [bearerToken, setBearerToken] = useState("");

  const [syncing, setSyncing] = useState<string | null>(null);
  const [syncResults, setSyncResults] = useState<Record<string, SyncOutcome>>(
    {},
  );
  const [syncErrors, setSyncErrors] = useState<Record<string, string>>({});
  const [testResults, setTestResults] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      const res = await fetch("/api/admin/integrations/mcp");
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Connections could not be loaded. Try again."),
        );
      }
      setConnections((await res.json()) as Connection[]);
    } catch (e) {
      setError(
        displayErrorMessage(e, "Connections could not be loaded. Try again."),
      );
    } finally {
      setStatus("idle");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setStatus("saving");
    setError("");
    try {
      const res = await fetch("/api/admin/integrations/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          serverUrl,
          transport,
          authType,
          bearerToken: authType === "bearer" ? bearerToken : undefined,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The connection could not be added. Try again."),
        );
      }
      setName("");
      setServerUrl("");
      setBearerToken("");
      setAuthType("none");
      setTransport("http");
      await load();
    } catch (e) {
      setError(
        displayErrorMessage(e, "The connection could not be added. Try again."),
      );
    } finally {
      setStatus("idle");
    }
  }

  async function handleTest(id: string) {
    setStatus("testing");
    setError("");
    setTestResults((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const res = await fetch(`/api/admin/integrations/mcp/${id}/test`, {
        method: "POST",
      });
      const body = (await res.json().catch(() => ({}))) as {
        accountLabel?: string;
        error?: string;
      };
      if (!res.ok) {
        // body.error is authored by our test route and safe to display.
        throw new ApiMessageError(
          typeof body.error === "string" && body.error.trim()
            ? body.error
            : "The connection test did not pass. Try again.",
        );
      }
      // A test that reloads the row and says nothing reads as a no-op. Name the
      // account the provider answered with, which is the thing being verified.
      setTestResults((prev) => ({
        ...prev,
        [id]: body.accountLabel
          ? `Reached the provider as ${body.accountLabel}.`
          : "Reached the provider.",
      }));
      await load();
    } catch (e) {
      setError(
        displayErrorMessage(e, "The connection test did not pass. Try again."),
      );
    } finally {
      setStatus("idle");
    }
  }

  async function handleSync(provider: string) {
    setSyncing(provider);
    setSyncErrors((prev) => {
      const next = { ...prev };
      delete next[provider];
      return next;
    });
    try {
      const res = await fetch("/api/admin/contacts/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      const body = (await res.json().catch(() => ({}))) as
        | (SyncOutcome & { error?: string })
        | { error?: string };
      if (!res.ok || "error" in body) {
        // body.error is authored by our sync route and safe to display.
        throw new ApiMessageError(
          "error" in body && typeof body.error === "string" && body.error.trim()
            ? body.error
            : "The sync did not complete. Try again.",
        );
      }
      setSyncResults((prev) => ({
        ...prev,
        [provider]: body as SyncOutcome,
      }));
    } catch (e) {
      setSyncErrors((prev) => ({
        ...prev,
        [provider]: displayErrorMessage(e, "The sync did not complete. Try again."),
      }));
    } finally {
      setSyncing(null);
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Remove the "${name}" MCP connection?`)) return;
    setStatus("deleting");
    setError("");
    try {
      const res = await fetch(`/api/admin/integrations/mcp/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The connection could not be removed. Try again."),
        );
      }
      await load();
    } catch (e) {
      setError(
        displayErrorMessage(e, "The connection could not be removed. Try again."),
      );
    } finally {
      setStatus("idle");
    }
  }

  // Find existing connection by oauthProvider id so the vendor gallery
  // can render "Connected" vs "Connect" state without a separate API call.
  const connectionByProvider = new Map<string, Connection>();
  for (const c of connections) {
    if (c.oauthProvider) connectionByProvider.set(c.oauthProvider, c);
  }

  return (
    <div className="rounded-lg border border-card-border bg-card p-6">
      <div className="mb-4">
        <h2 className="font-heading text-xl text-steel">Connected apps</h2>
        <p className="mt-1 text-sm text-muted">
          Connect apps so the Assistant Producer can use their tools.
          One-click vendor connections below; custom connections (bearer
          token or no auth) further down.
        </p>
      </div>

      {error ? (
        <div className="mb-4 rounded border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">
          {error}
        </div>
      ) : null}

      <div className="mb-6">
        <h3 className="mb-3 font-heading text-sm uppercase tracking-wide text-muted">
          One-click vendors
        </h3>
        <ul className="grid gap-3 sm:grid-cols-2">
          {OAUTH_VENDORS.map((v) => {
            const existing = connectionByProvider.get(v.id);
            const isConnected = existing?.status === "connected";
            const isError = existing?.status === "error";
            const showSync = isConnected && v.syncLabel !== null;
            const isSyncing = syncing === v.id;
            const result = syncResults[v.id];
            const syncError = syncErrors[v.id];
            return (
              <li
                key={v.id}
                className="rounded border border-card-border bg-black/40 p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-steel">
                        {v.displayName}
                      </span>
                      {existing ? <StatusPill status={existing.status} /> : null}
                    </div>
                    <p className="mt-1 text-xs text-muted">{v.description}</p>
                    {existing?.lastError ? (
                      <p className="mt-1 text-xs text-red-300">
                        Last error: {existing.lastError}
                      </p>
                    ) : null}
                    {result ? (
                      <p className="mt-2 text-xs text-emerald-200">
                        Imported {result.fetched.toLocaleString()}:{" "}
                        {result.created.toLocaleString()} new,{" "}
                        {result.filled.toLocaleString()} merged,{" "}
                        {result.unchanged.toLocaleString()} up to date
                        {result.failed > 0
                          ? `, ${result.failed.toLocaleString()} failed`
                          : ""}
                        .
                      </p>
                    ) : null}
                    {syncError ? (
                      <p className="mt-2 text-xs text-red-300">
                        Sync failed: {syncError}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <a
                      href={`/api/admin/integrations/mcp/${v.id}/oauth/start`}
                      className="rounded bg-steel px-3 py-1.5 text-xs font-medium text-black hover:bg-chrome"
                    >
                      {isConnected
                        ? "Reconnect"
                        : isError
                          ? "Retry connect"
                          : "Connect"}
                    </a>
                    {showSync ? (
                      <button
                        type="button"
                        onClick={() => handleSync(v.id)}
                        disabled={isSyncing}
                        className="rounded border border-card-border px-3 py-1.5 text-xs font-medium text-steel hover:bg-card-border/40 disabled:opacity-50"
                      >
                        {isSyncing ? "Syncing…" : v.syncLabel}
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {connections.length === 0 && status !== "loading" ? (
        <p className="mb-4 text-sm text-muted">
          No MCP connections yet. Add one below.
        </p>
      ) : (
        <ul className="mb-6 divide-y divide-card-border">
          {connections.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-steel">{c.name}</span>
                  <StatusPill status={c.status} />
                </div>
                <div className="mt-1 text-xs text-muted">
                  {c.transport.toUpperCase()} · {c.serverUrl} · auth: {c.authType}
                </div>
                <div className="mt-1 text-xs text-muted">
                  {c.tools.length} tool{c.tools.length === 1 ? "" : "s"}
                  {c.tools.length > 0
                    ? ": " +
                      c.tools
                        .slice(0, 4)
                        .map((t) => `mcp_${c.slug}_${t.toolName}`)
                        .join(", ") +
                      (c.tools.length > 4 ? `, +${c.tools.length - 4}` : "")
                    : ""}
                </div>
                {c.lastError ? (
                  <div className="mt-1 text-xs text-red-300">
                    Last error: {c.lastError}
                  </div>
                ) : null}
                {c.lastConnectedAt ? (
                  <div className="mt-1 text-xs text-muted">
                    Last connected:{" "}
                    {formatAdminDate(new Date(c.lastConnectedAt))}
                  </div>
                ) : null}
                {testResults[c.id] ? (
                  <div className="mt-1 text-xs text-emerald-200">
                    {testResults[c.id]}
                  </div>
                ) : null}
                {!c.oauthProvider ? (
                  <div className="mt-1 text-xs text-muted">
                    Stored, but not in use: reading tools from a custom MCP
                    server is not built yet, so nothing here reaches the
                    Assistant Producer.
                  </div>
                ) : null}
              </div>
              <div className="flex shrink-0 gap-2">
                {/*
                  Only an OAuth connection can be tested. The route answers 501
                  for a custom server, and a button whose only outcome is a
                  refusal is not a control.
                */}
                {c.oauthProvider ? (
                  <button
                    type="button"
                    onClick={() => handleTest(c.id)}
                    disabled={status !== "idle"}
                    className="rounded border border-card-border px-3 py-1 text-xs text-steel hover:bg-card-border/40 disabled:opacity-50"
                  >
                    {status === "testing" ? "Testing..." : "Test"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => handleDelete(c.id, c.name)}
                  disabled={status !== "idle"}
                  className="rounded border border-[#7e2f2f]/50 px-3 py-1 text-xs font-medium text-[#7e2f2f] hover:bg-[#f3e4df] disabled:opacity-50"
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleAdd} className="space-y-3">
        <h3 className="font-heading text-sm uppercase tracking-wide text-muted">
          Add a custom MCP server
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block text-muted">Name</span>
            <input aria-label="Name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My MCP server"
              className="w-full rounded border border-card-border bg-black px-2 py-1.5 text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-muted">Server URL</span>
            <input aria-label="https://your-mcp-server.example.com/mcp"
              type="url"
              required
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="https://your-mcp-server.example.com/mcp"
              className="w-full rounded border border-card-border bg-black px-2 py-1.5 text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
            />
          </label>
        </div>
        <details className="rounded border border-card-border bg-black/20 p-3">
          <summary className="cursor-pointer text-xs uppercase tracking-wide text-muted">
            Advanced
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block text-muted">Transport</span>
              <select
                value={transport}
                onChange={(e) => setTransport(e.target.value as "http" | "sse")}
                className="w-full rounded border border-card-border bg-black px-2 py-1.5 text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
              >
                <option value="http">HTTP (streamable)</option>
                <option value="sse">SSE</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-muted">Auth</span>
              <select
                value={authType}
                onChange={(e) =>
                  setAuthType(e.target.value as "none" | "bearer")
                }
                className="w-full rounded border border-card-border bg-black px-2 py-1.5 text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
              >
                <option value="none">None</option>
                <option value="bearer">Bearer token</option>
              </select>
            </label>
          </div>
          {authType === "bearer" ? (
            <label className="mt-3 block text-sm">
              <span className="mb-1 block text-muted">Bearer token</span>
              <input aria-label="opaque token, stored AES-256-GCM encrypted"
                type="password"
                required
                value={bearerToken}
                onChange={(e) => setBearerToken(e.target.value)}
                placeholder="opaque token, stored AES-256-GCM encrypted"
                className="w-full rounded border border-card-border bg-black px-2 py-1.5 font-mono text-xs text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
              />
            </label>
          ) : null}
        </details>
        <button
          type="submit"
          disabled={status !== "idle"}
          className="rounded bg-steel px-4 py-1.5 text-sm font-medium text-black hover:bg-chrome disabled:opacity-50"
        >
          {status === "saving" ? "Connecting…" : "Connect"}
        </button>
      </form>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    connected: "border-emerald-700 bg-emerald-950/40 text-emerald-200",
    disconnected: "border-card-border bg-card text-muted",
    error: "border-red-900 bg-red-950/40 text-red-200",
  };
  const cls = styles[status] ?? styles.disconnected;
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide ${cls}`}
    >
      {status}
    </span>
  );
}
