"use client";

import { useEffect, useState } from "react";
import {
  drivePickerConfig,
  openDrivePicker,
} from "@/components/system/GoogleDrivePicker";

/**
 * One quiet line on a working page that offers the integration that page can
 * use, and starts the same sign-in the Integrations page does.
 *
 * It renders nothing when the service cannot be connected on this deployment,
 * when the viewer cannot manage integrations (the status read is admin only
 * and answers 403), when the person dismissed it, or when the service is
 * already connected and this page has no existing action for it. When it is
 * connected and an endpoint already does the useful thing, the line offers
 * that action instead. Nothing here syncs anything new.
 */

export type ConnectPromptProvider =
  | "google_people"
  | "google_drive"
  | "google_calendar"
  | "vimeo"
  | "frameio"
  | "quickbooks";

interface StatusRow {
  id: string;
  connected: boolean;
  available: boolean;
}

interface Copy {
  name: string;
  pitch: string;
  connectLabel: string;
  action?: { label: string; busyLabel: string };
}

const COPY: Record<ConnectPromptProvider, Copy> = {
  google_people: {
    name: "Google Contacts",
    pitch: "Bring your crew, clients and vendors in from Google Contacts.",
    connectLabel: "Connect Google",
    action: { label: "Import from Google", busyLabel: "Importing..." },
  },
  google_calendar: {
    name: "Google Calendar",
    pitch: "Put shoot days on your Google Calendar.",
    connectLabel: "Connect Google",
    action: { label: "Send shoot days to Google Calendar", busyLabel: "Sending..." },
  },
  google_drive: {
    name: "Google Drive",
    pitch: "Let the Assistant read scripts, treatments and project files from Drive.",
    connectLabel: "Connect Google",
    action: { label: "Pick from Drive", busyLabel: "Opening Drive..." },
  },
  frameio: {
    name: "Frame.io",
    pitch: "Let the Assistant read client comments, versions and review links on your cuts.",
    connectLabel: "Connect Frame.io",
  },
  vimeo: {
    name: "Vimeo",
    pitch: "Let the Assistant read your Vimeo videos, comments and transcripts.",
    connectLabel: "Connect Vimeo",
  },
  quickbooks: {
    name: "QuickBooks",
    pitch: "Send clients and invoices to QuickBooks Online.",
    connectLabel: "Connect QuickBooks",
  },
};

const GOOGLE_PROVIDERS = new Set<ConnectPromptProvider>([
  "google_people",
  "google_drive",
  "google_calendar",
]);

const DISMISS_KEY_PREFIX = "pe_connect_prompt_dismissed_";

// One status read per page load, shared by every prompt on the page.
let statusRequest: Promise<StatusRow[] | null> | null = null;

function loadStatus(): Promise<StatusRow[] | null> {
  if (!statusRequest) {
    statusRequest = fetch("/api/system/integrations", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        const body: unknown = await response.json().catch(() => null);
        return Array.isArray(body) ? (body as StatusRow[]) : null;
      })
      .catch(() => {
        // failure-honesty: silent because the prompt is an optional hint. A
        // failed status read hides it and the page itself is unaffected.
        return null;
      });
  }
  return statusRequest;
}

function readDismissed(provider: ConnectPromptProvider): boolean {
  try {
    return window.localStorage.getItem(`${DISMISS_KEY_PREFIX}${provider}`) === "1";
  } catch {
    return false;
  }
}

function writeDismissed(provider: ConnectPromptProvider) {
  try {
    window.localStorage.setItem(`${DISMISS_KEY_PREFIX}${provider}`, "1");
  } catch {
    // Storage blocked: the prompt hides for this visit only.
  }
}

/** The page the person is on, so the sign-in brings them back here. */
function currentReturnTo(): string {
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  params.delete("connected");
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ""}`;
}

export function connectStartUrl(
  provider: Exclude<ConnectPromptProvider, "quickbooks">,
  returnTo: string,
): string {
  const flow = GOOGLE_PROVIDERS.has(provider) ? "google" : provider;
  return `/api/admin/integrations/mcp/${flow}/oauth/start?returnTo=${encodeURIComponent(returnTo)}`;
}

export default function ConnectPrompt({
  provider,
  className = "",
}: {
  provider: ConnectPromptProvider;
  className?: string;
}) {
  const copy = COPY[provider];
  const [row, setRow] = useState<StatusRow | null>(null);
  const [dismissed, setDismissed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let live = true;
    void loadStatus().then((rows) => {
      if (!live) return;
      // Read after mount, never during render, so the server and first client
      // render agree (both hidden) and storage is only touched in the browser.
      setDismissed(readDismissed(provider));
      setRow(rows?.find((candidate) => candidate.id === provider) ?? null);
    });
    return () => {
      live = false;
    };
  }, [provider]);

  if (!row || !row.available || dismissed) return null;

  const pickerReady = drivePickerConfig() !== null;
  const action =
    row.connected && copy.action && (provider !== "google_drive" || pickerReady)
      ? copy.action
      : null;
  if (row.connected && !action) return null;

  async function connect() {
    setBusy(true);
    setMessage("");
    if (provider !== "quickbooks") {
      window.location.assign(connectStartUrl(provider, currentReturnTo()));
      return;
    }
    try {
      const response = await fetch("/api/admin/quickbooks/connect", { method: "POST" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.authUrl !== "string") {
        throw new Error(
          typeof body.error === "string"
            ? body.error
            : "QuickBooks could not be connected. Try again.",
        );
      }
      window.location.assign(body.authUrl);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "QuickBooks could not be connected. Try again.");
      setBusy(false);
    }
  }

  async function runAction() {
    setBusy(true);
    setMessage("");
    try {
      if (provider === "google_drive") {
        const picked = await openDrivePicker();
        if (picked.length === 0) return;
        const response = await fetch("/api/system/integrations/google_drive/picker", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: picked }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(typeof body.error === "string" ? body.error : "Drive files could not be saved. Try again.");
        }
        setMessage(`The Assistant can now use ${picked.length} more Drive ${picked.length === 1 ? "item" : "items"}.`);
        return;
      }
      const response = await fetch(`/api/system/integrations/${provider}/sync`, { method: "POST" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof body.error === "string" ? body.error : `${copy.name} could not be synced. Try again.`);
      }
      setMessage(provider === "google_people" ? "Import finished. Refresh to see new people." : "Shoot days sent to Google Calendar.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const buttonClass =
    "inline-flex min-h-9 items-center justify-center border border-card-border px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-steel transition-colors hover:border-steel disabled:opacity-50";

  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 border border-card-border px-3 py-2 text-xs text-muted ${className}`}
      data-connect-prompt={provider}
    >
      <span className="min-w-0 flex-1">{row.connected ? `${copy.name} is connected.` : copy.pitch}</span>
      {action ? (
        <button type="button" className={buttonClass} disabled={busy} onClick={runAction}>
          {busy ? action.busyLabel : action.label}
        </button>
      ) : (
        <button type="button" className={buttonClass} disabled={busy} onClick={connect}>
          {busy ? "Opening..." : copy.connectLabel}
        </button>
      )}
      <button
        type="button"
        aria-label={`Hide the ${copy.name} prompt`}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-white"
        onClick={() => {
          writeDismissed(provider);
          setDismissed(true);
        }}
      >
        Hide
      </button>
      {message ? (
        <p className="w-full text-xs text-muted" aria-live="polite">
          {message}
        </p>
      ) : null}
    </div>
  );
}
