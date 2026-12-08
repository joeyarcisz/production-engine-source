"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import {
  drivePickerConfig,
  isSafariBrowser,
  openDrivePicker,
  SAFARI_DRIVE_PICKER_NOTE,
} from "@/components/system/GoogleDrivePicker";
import { IntegrationProviderIcon } from "@/components/system/IntegrationProviderIcon";

const noopSubscribe = () => () => {};

type IntegrationId =
  | "google_people"
  | "google_drive"
  | "google_calendar"
  | "google_sheets"
  | "vimeo"
  | "frameio"
  | "quickbooks";

type SyncSummary = Partial<
  Record<
    "fetched" | "created" | "updated" | "filled" | "unchanged" | "skipped" | "failed",
    number
  >
>;

type Integration = {
  id: IntegrationId;
  name: string;
  description: string;
  connectLabel: string;
  syncLabel: string | null;
  autoSyncOnConnect: boolean;
  state: "not_connected" | "connected" | "needs_attention";
  connected: boolean;
  /** False when this deployment has no sign-in to send the customer to. */
  available: boolean;
  accountLabel: string | null;
  lastActivityAt: string | null;
  lastError: string | null;
  syncSummary: SyncSummary | null;
  /** "google" for the rows that share one Google sign-in. */
  group?: "google" | null;
  /** Google Drive only: what the workspace chose in the Picker. */
  pickedItems?: Array<{ id: string; name: string; isFolder: boolean }>;
  /** Google Drive only: the connection sees chosen files only. */
  limitedToPickedFiles?: boolean;
};

const GOOGLE_OAUTH_START = "/api/admin/integrations/mcp/google/oauth/start";

const DEFAULT_INTEGRATIONS: Integration[] = [
  {
    id: "google_people",
    name: "Google Contacts",
    description:
      "Import clients, crew, and vendors into People. Existing records are merged, not overwritten.",
    connectLabel: "Connect Google",
    group: "google",
    syncLabel: "Sync contacts",
    autoSyncOnConnect: true,
    state: "not_connected",
    connected: false,
    available: true,
    accountLabel: null,
    lastActivityAt: null,
    lastError: null,
    syncSummary: null,
  },
  {
    id: "google_drive",
    name: "Google Drive",
    description:
      "Let Assistant Producer find scripts, treatments, brand books, and project files.",
    connectLabel: "Connect Google",
    group: "google",
    syncLabel: null,
    autoSyncOnConnect: false,
    state: "not_connected",
    connected: false,
    available: true,
    accountLabel: null,
    lastActivityAt: null,
    lastError: null,
    syncSummary: null,
  },
  {
    id: "google_calendar",
    name: "Google Calendar",
    description:
      "Add and update Production Engine shoot days in your Google Calendar.",
    connectLabel: "Connect Google",
    group: "google",
    syncLabel: "Sync shoot days",
    autoSyncOnConnect: true,
    state: "not_connected",
    connected: false,
    available: true,
    accountLabel: null,
    lastActivityAt: null,
    lastError: null,
    syncSummary: null,
  },
  {
    id: "google_sheets",
    name: "Google Sheets",
    description:
      "Keep a live workbook of projects, budgets and invoices, and import people and budget lines.",
    connectLabel: "Connect Google",
    group: "google",
    syncLabel: null,
    autoSyncOnConnect: false,
    state: "not_connected",
    connected: false,
    available: true,
    accountLabel: null,
    lastActivityAt: null,
    lastError: null,
    syncSummary: null,
  },
  {
    id: "vimeo",
    name: "Vimeo",
    description:
      "Let Assistant Producer find videos, comments, transcripts, and viewing data.",
    connectLabel: "Connect Vimeo",
    syncLabel: null,
    autoSyncOnConnect: false,
    state: "not_connected",
    connected: false,
    available: true,
    accountLabel: null,
    lastActivityAt: null,
    lastError: null,
    syncSummary: null,
  },
  {
    id: "frameio",
    name: "Frame.io",
    description:
      "Bring review links, client comments, and version history for your cuts into Production Engine.",
    connectLabel: "Connect Frame.io",
    syncLabel: null,
    autoSyncOnConnect: false,
    state: "not_connected",
    connected: false,
    available: true,
    accountLabel: null,
    lastActivityAt: null,
    lastError: null,
    syncSummary: null,
  },
  {
    id: "quickbooks",
    name: "QuickBooks",
    // Keep in step with lib/integrations/catalog.ts, which is what the fetch
    // below replaces this placeholder with. Payments are not read back.
    description:
      "Send clients and invoices to QuickBooks Online. Payments stay in Production Engine.",
    connectLabel: "Connect QuickBooks",
    syncLabel: "Sync QuickBooks",
    autoSyncOnConnect: false,
    state: "not_connected",
    connected: false,
    available: true,
    accountLabel: null,
    lastActivityAt: null,
    lastError: null,
    syncSummary: null,
  },
];

function integrationName(id: string | null): string {
  if (id === "google") return "Google";
  return (
    DEFAULT_INTEGRATIONS.find((integration) => integration.id === id)?.name ??
    "The service"
  );
}

function resultMessage(id: string | null, result: string | null): string {
  if (!result) return "";
  const name = integrationName(id);
  if (result === "cancelled") {
    return `${name} was not connected. Your Production Engine data was not changed.`;
  }
  if (result === "expired") {
    return `${name} sign-in expired. Try connecting again.`;
  }
  if (result === "unconfigured") {
    return `${name} is not set up in Production Engine yet, so it cannot be connected. Trying again will not help.`;
  }
  if (result === "unavailable") {
    return `${name} connection is temporarily unavailable. Your Production Engine data was not changed. Try again later.`;
  }
  // Frame.io signs in through Adobe. These two are settled by the
  // customer: the admin, or (not-entitled) a mismatched Adobe ID email.
  if (result === "admin-blocked") {
    return `Your Adobe admin needs to allow Production Engine before ${name} can connect. Your Production Engine data was not changed.`;
  }
  if (result === "not-entitled") {
    return `Adobe signed you in, but ${name} did not accept it. Sign in with the Adobe ID that uses the same email as your ${name} account, or ask your Adobe admin to turn on ${name} access. Your Production Engine data was not changed.`;
  }
  if (result === "not-found") return "That integration is not available.";
  return `${name} could not be connected. Your Production Engine data was not changed. Try again.`;
}

function summaryText(summary: SyncSummary | null): string | null {
  if (!summary) return null;
  const parts = [
    summary.created ? `${summary.created} new` : null,
    summary.filled ? `${summary.filled} merged` : null,
    summary.updated ? `${summary.updated} updated` : null,
    summary.unchanged ? `${summary.unchanged} up to date` : null,
    summary.failed ? `${summary.failed} failed` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function activityText(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `Last activity ${new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date)}`;
}

/**
 * `detail` is the QuickBooks connection panel, server-rendered and handed in
 * so it lands under the row it belongs to rather than after the footer note
 * that closes the page. It is a ReactNode, not an import, because this file is
 * a client component and that panel's data is a tenant-scoped read.
 */
export function IntegrationsManager({ detail }: { detail?: ReactNode }) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [rows, setRows] = useState<Integration[]>(DEFAULT_INTEGRATIONS);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<IntegrationId | null>(null);
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<"success" | "error">("success");
  const initialSyncStarted = useRef(false);
  const [offerPicker, setOfferPicker] = useState(false);
  const pickerConfigured = drivePickerConfig() !== null;
  const safari = useSyncExternalStore(
    noopSubscribe,
    () => isSafariBrowser(navigator.userAgent),
    () => false,
  );

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/system/integrations", {
        cache: "no-store",
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(body)) {
        throw new Error("Connections could not be loaded");
      }
      setRows(body as Integration[]);
    } catch {
      setMessage("Connections could not be loaded. Try refreshing the page.");
      setMessageKind("error");
    } finally {
      setLoading(false);
    }
  }, []);

  const sync = useCallback(
    async (integration: Integration, automatic = false) => {
      setBusyId(integration.id);
      if (!automatic) setMessage("");
      try {
        const endpoint =
          integration.id === "quickbooks"
            ? "/api/admin/quickbooks/read-sync"
            : `/api/system/integrations/${integration.id}/sync`;
        const response = await fetch(endpoint, { method: "POST" });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(
            typeof body.error === "string"
              ? body.error
              : `${integration.name} could not be synced`,
          );
        }
        const details = summaryText(body as SyncSummary);
        setMessage(
          `${integration.name} synced${details ? `: ${details}` : ""}.`,
        );
        setMessageKind("success");
        await load();
      } catch (cause) {
        setMessage(
          cause instanceof Error
            ? cause.message
            : `${integration.name} could not be synced. Try again.`,
        );
        setMessageKind("error");
      } finally {
        setBusyId(null);
      }
    },
    [load],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    const result = params.get("result");
    if (connected) {
      queueMicrotask(() => {
        setMessage(`${integrationName(connected)} connected.`);
        setMessageKind("success");
      });
    } else if (result) {
      queueMicrotask(() => {
        setMessage(resultMessage(params.get("integration"), result));
        setMessageKind("error");
      });
    }
    queueMicrotask(() => void load());
  }, [load]);

  useEffect(() => {
    if (loading || initialSyncStarted.current) return;
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    if (!connected) return;
    initialSyncStarted.current = true;
    window.history.replaceState({}, "", window.location.pathname);
    // One Google sign-in connects up to four rows. Sync each one that asks
    // for it, one after another, and offer the Drive picker straight away.
    const targets = rows.filter((row) =>
      connected === "google" ? row.group === "google" : row.id === connected,
    );
    if (
      connected === "google" &&
      targets.some((row) => row.id === "google_drive" && row.limitedToPickedFiles)
    ) {
      queueMicrotask(() => setOfferPicker(true));
    }
    const toSync = targets.filter(
      (row) => row.connected && row.autoSyncOnConnect,
    );
    if (toSync.length > 0) {
      queueMicrotask(async () => {
        for (const row of toSync) await sync(row, true);
      });
    }
  }, [loading, rows, sync]);

  async function chooseDriveFiles(integration: Integration) {
    setOfferPicker(false);
    setBusyId(integration.id);
    setMessage("");
    try {
      const picked = await openDrivePicker();
      if (picked.length === 0) return;
      const response = await fetch(
        "/api/system/integrations/google_drive/picker",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: picked }),
        },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof body.error === "string"
            ? body.error
            : "Drive files could not be saved. Try again.",
        );
      }
      setMessage(
        `Assistant Producer can now use ${picked.length} more Drive ${
          picked.length === 1 ? "item" : "items"
        }.`,
      );
      setMessageKind("success");
      await load();
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "Google Drive could not be opened. Try again.",
      );
      setMessageKind("error");
    } finally {
      setBusyId(null);
    }
  }

  async function connect(integration: Integration) {
    setMessage("");
    setBusyId(integration.id);
    if (integration.group === "google") {
      window.location.assign(GOOGLE_OAUTH_START);
      return;
    }
    if (integration.id !== "quickbooks") {
      window.location.assign(
        `/api/admin/integrations/mcp/${integration.id}/oauth/start`,
      );
      return;
    }
    try {
      const response = await fetch("/api/admin/quickbooks/connect", {
        method: "POST",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.authUrl !== "string") {
        // The route says why when it knows why, and one of its reasons is
        // permanent. Replacing it with "Try again" sends the owner in a loop.
        throw new Error(
          typeof body.error === "string"
            ? body.error
            : "QuickBooks connection could not be started. Try again.",
        );
      }
      window.location.assign(body.authUrl);
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : "QuickBooks connection could not be started. Try again.",
      );
      setMessageKind("error");
      setBusyId(null);
    }
  }

  async function disconnect(integration: Integration) {
    const google = integration.group === "google";
    const approved = await confirm({
      title: google ? "Disconnect Google?" : `Disconnect ${integration.name}?`,
      message: google
        ? "Contacts, Drive, Calendar and Sheets share one Google sign-in, so all four stop together. Imported Production Engine records stay in place, and you can reconnect at any time."
        : `Production Engine will stop using ${integration.name}. Imported Production Engine records stay in place, and you can reconnect at any time.`,
      confirmLabel: google ? "Disconnect Google" : `Disconnect ${integration.name}`,
      destructive: true,
    });
    if (!approved) return;
    setBusyId(integration.id);
    setMessage("");
    try {
      const response = await fetch(
        integration.id === "quickbooks"
          ? "/api/admin/quickbooks/disconnect"
          : `/api/system/integrations/${integration.id}`,
        { method: integration.id === "quickbooks" ? "POST" : "DELETE" },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof body.error === "string"
            ? body.error
            : `${integration.name} could not be disconnected`,
        );
      }
      setMessage(
        `${google ? "Google" : integration.name} disconnected. Existing records remain.`,
      );
      setMessageKind("success");
      await load();
    } catch (cause) {
      setMessage(
        cause instanceof Error
          ? cause.message
          : `${integration.name} could not be disconnected. Try again.`,
      );
      setMessageKind("error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="border-y border-card-border">
        <ul aria-busy={loading}>
          {rows.map((integration) => {
            const busy = busyId === integration.id;
            const syncSummary = summaryText(integration.syncSummary);
            const activity = activityText(integration.lastActivityAt);
            const driveNote =
              integration.id === "google_drive" &&
              integration.connected &&
              integration.limitedToPickedFiles
                ? integration.pickedItems && integration.pickedItems.length > 0
                  ? `Can use ${integration.pickedItems
                      .slice(0, 3)
                      .map((item) => item.name)
                      .join(", ")}${
                      integration.pickedItems.length > 3
                        ? ` and ${integration.pickedItems.length - 3} more`
                        : ""
                    }`
                  : "No Drive files chosen yet"
                : null;
            return (
              <li
                key={integration.id}
                id={`connect-${integration.id}`}
                className="scroll-mt-24 border-b border-card-border px-4 py-1.5 last:border-b-0 sm:px-5"
              >
                <div className="grid gap-2 sm:grid-cols-[20px_minmax(0,1fr)_auto] sm:items-center sm:gap-3">
                  <div className="hidden h-5 w-5 items-center justify-center sm:flex [&_svg]:h-5 [&_svg]:w-5 [&_img]:h-5 [&_img]:w-5">
                    <IntegrationProviderIcon id={integration.id} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-start gap-2 sm:block">
                      <div className="flex h-5 w-5 shrink-0 items-center justify-center sm:hidden [&_svg]:h-5 [&_svg]:w-5 [&_img]:h-5 [&_img]:w-5">
                        <IntegrationProviderIcon id={integration.id} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <h2 className="text-sm font-semibold text-steel">
                            {integration.name}
                          </h2>
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[.12em] ${
                              integration.state === "connected"
                                ? "text-green-700"
                                : integration.state === "needs_attention"
                                  ? "text-amber-700"
                                  : "text-muted"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                integration.state === "connected"
                                  ? "bg-green-700"
                                  : integration.state === "needs_attention"
                                    ? "bg-amber-700"
                                    : "bg-zinc-400"
                              }`}
                            />
                            {loading
                              ? "Checking"
                              : integration.state === "connected"
                              ? "Connected"
                              : integration.state === "needs_attention"
                                ? "Needs attention"
                                : integration.available
                                  ? "Not connected"
                                  : "Not available"}
                          </span>
                          {/* One line on desktop: the description sits beside
                              the name and truncates, with the full text on hover. */}
                          <p
                            title={integration.description}
                            className="w-full text-xs text-muted sm:w-auto sm:min-w-0 sm:flex-1 sm:basis-0 sm:truncate"
                          >
                            {integration.description}
                          </p>
                        </div>
                      </div>
                    </div>
                    {(integration.accountLabel || syncSummary || activity || driveNote || integration.lastError) && (
                      <div className="text-[11px] text-muted">
                        {(integration.accountLabel || syncSummary || activity || driveNote) && (
                          <p>
                            {[integration.accountLabel, syncSummary, activity, driveNote]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                        {integration.lastError && (
                          <p className="text-amber-700">{integration.lastError}</p>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:justify-end">
                    {loading ? (
                      // Until the real status arrives every row is the
                      // default "not connected" placeholder. Showing a
                      // Connect button then would tell a connected workspace
                      // it had been disconnected.
                      <p className="text-xs text-muted">Checking...</p>
                    ) : !integration.connected && !integration.available ? (
                      <p className="text-sm leading-relaxed text-muted">
                        {/* The chip on this row already says Not available, so
                            this line carries only what the chip cannot: why,
                            and that it is nothing the customer can act on. */}
                        Production Engine has not set this one up yet.
                      </p>
                    ) : !integration.connected ? (
                      <button
                        type="button"
                        onClick={() => void connect(integration)}
                        disabled={busy}
                        className="min-h-6 whitespace-nowrap border border-card-border bg-steel px-2.5 text-xs font-semibold text-black transition-colors hover:bg-[#43392f] disabled:cursor-wait disabled:opacity-60"
                      >
                        {busy ? "Opening sign in…" : integration.connectLabel}
                      </button>
                    ) : (
                      <>
                        {integration.id === "google_drive" &&
                          integration.limitedToPickedFiles &&
                          (pickerConfigured ? (
                            <>
                              {!safari && (
                              <button
                                type="button"
                                onClick={() => void chooseDriveFiles(integration)}
                                disabled={busy}
                                className="min-h-6 whitespace-nowrap border border-card-border bg-steel px-2.5 text-xs font-semibold text-black transition-colors hover:bg-[#43392f] disabled:cursor-wait disabled:opacity-60"
                              >
                                {busy ? "Opening Drive…" : "Choose Drive files or folders"}
                              </button>
                              )}
                              {safari && (
                                // A short label keeps this column as narrow as
                                // a button; the full reason is on hover.
                                <p
                                  title={SAFARI_DRIVE_PICKER_NOTE}
                                  className="cursor-help whitespace-nowrap text-xs text-muted underline decoration-dotted underline-offset-2"
                                >
                                  Choose files in Chrome or Firefox
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-sm leading-relaxed text-muted">
                              Choosing Drive files is not set up yet.
                            </p>
                          ))}
                        {integration.syncLabel && (
                          <button
                            type="button"
                            onClick={() => void sync(integration)}
                            disabled={busy}
                            className="min-h-6 whitespace-nowrap border border-card-border bg-steel px-2.5 text-xs font-semibold text-black transition-colors hover:bg-[#43392f] disabled:cursor-wait disabled:opacity-60"
                          >
                            {busy ? "Syncing…" : integration.syncLabel}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void disconnect(integration)}
                          disabled={busy}
                          className="min-h-6 whitespace-nowrap border border-card-border px-2.5 text-xs font-medium text-chrome transition-colors hover:text-steel disabled:cursor-wait disabled:opacity-60"
                        >
                          Disconnect
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div aria-live="polite" aria-atomic="true" className="min-h-6">
        {message && (
          <p
            className={`mt-4 text-sm ${
              messageKind === "error" ? "text-amber-700" : "text-green-700"
            }`}
          >
            {message}
          </p>
        )}
      </div>

      {offerPicker && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-chrome">
          <p>
            Google is connected.{" "}
            <a href="#google-sheets" className="font-semibold underline">
              Create your live Google Sheets workbook
            </a>{" "}
            below.
          </p>
          {pickerConfigured && !safari && (
            <button
              type="button"
              onClick={() => {
                const drive = rows.find((row) => row.id === "google_drive");
                if (drive) void chooseDriveFiles(drive);
              }}
              className="min-h-11 border border-card-border bg-steel px-4 text-sm font-semibold text-black transition-colors hover:bg-[#43392f]"
            >
              Choose Drive files or folders
            </button>
          )}
        </div>
      )}

      {detail ? <div className="mt-3">{detail}</div> : null}

      <p className="mt-3 text-xs text-muted">
        Only workspace owners and admins can connect or disconnect services.
      </p>
      {ConfirmDialogEl}
    </>
  );
}
