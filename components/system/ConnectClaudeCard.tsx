"use client";

import { useEffect, useRef, useState } from "react";
import { copyText, selectElementText } from "@/lib/clipboard";
import { formatAdminDate } from "@/lib/dates";
import { CHATGPT_DIRECTORY_URL, CLAUDE_DIRECTORY_URL } from "@/lib/entity";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

/**
 * Connect Claude by signing in: the person opens Production Engine's listing
 * in Claude's connector directory, clicks Connect, and approves on
 * /oauth/authorize. No token and no terminal (lib/oauth/server.ts). The
 * address stays on the card for ChatGPT and for adding it by hand. Lists what
 * is connected, with a way to disconnect each one.
 */

type ConnectionRow = {
  id: string;
  clientName: string;
  connectedByEmail: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

const quietButtonClasses =
  "border border-card-border px-3 py-1.5 text-xs uppercase tracking-widest text-chrome hover:text-white transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]";

function when(value: string) {
  return formatAdminDate(value, { year: "numeric", month: "short", day: "numeric" });
}

export default function ConnectClaudeCard({ address }: { address: string }) {
  const [connections, setConnections] = useState<ConnectionRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const addressRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/integrations/oauth/connections");
        if (!res.ok) throw new ApiMessageError(await readApiError(res, "Connected apps could not load."));
        const body = (await res.json()) as { connections: ConnectionRow[] };
        if (!cancelled) setConnections(body.connections);
      } catch (err) {
        if (!cancelled) setError(displayErrorMessage(err, "Connected apps could not load."));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function copyAddress() {
    if (await copyText(address)) {
      setCopied(true);
    } else {
      // Some browsers refuse the clipboard. Select it so Cmd+C finishes the job.
      selectElementText(addressRef.current);
      setError("Copy did not work in this browser. The address is selected: press Cmd+C (or Ctrl+C) to copy it.");
    }
  }

  async function disconnect(row: ConnectionRow) {
    setBusy(row.id);
    setError("");
    try {
      const res = await fetch(`/api/admin/integrations/oauth/connections/${row.id}`, { method: "DELETE" });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "It could not be disconnected."));
      setConnections(((await res.json()) as { connections: ConnectionRow[] }).connections);
    } catch (err) {
      setError(displayErrorMessage(err, "It could not be disconnected."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-lg border border-card-border bg-card px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="font-heading text-base text-steel">Connect Claude or ChatGPT</h2>
        <p className="text-xs text-muted">
          Ask your assistant what&apos;s shooting, how jobs are tracking and who owes what. It reads this workspace, and in
          Claude it can also start an estimate if you approve that when connecting. It can&apos;t change anything else.
        </p>
      </div>

      {error && (
        <div role="alert" className="mt-2 px-3 py-2 text-xs bg-red-400/10 border border-red-400/30 text-red-400">
          {error}
        </div>
      )}

      <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-steel">
        <li>
          Open{" "}
          <a href={CLAUDE_DIRECTORY_URL} target="_blank" rel="noopener noreferrer" className="underline">
            Production Engine in Claude&apos;s connector directory
          </a>{" "}
          and click Connect.
        </li>
        <li>Sign in to Production Engine if it asks, then click Allow.</li>
      </ol>
      <div className="mt-3 text-sm text-steel">
        <p className="text-xs text-muted">Connecting ChatGPT, or adding Claude by hand? Use this address:</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <code
            ref={addressRef}
            className="min-w-0 flex-1 select-all break-all bg-card px-3 py-2 text-xs text-steel"
          >
            {address}
          </code>
          <button type="button" onClick={copyAddress} className={quietButtonClasses}>
            {copied ? "Copied" : "Copy address"}
          </button>
        </div>
      </div>
      <details className="mt-3 text-sm text-steel">
        <summary className="cursor-pointer">Connect ChatGPT</summary>
        <p className="mt-2">
          Open{" "}
          <a href={CHATGPT_DIRECTORY_URL} target="_blank" rel="noopener noreferrer" className="underline">
            Production Engine in ChatGPT&apos;s plugin directory
          </a>
          , add it, then sign in here and click Allow.
        </p>
        <p className="mt-2">
          To add it by hand instead, in ChatGPT Developer mode add a plugin using the same server address and OAuth.
          Use client ID <code>production-engine-chatgpt</code>, leave the client secret blank,
          and request the <code>read</code> scope. Sign in here and allow access to this workspace.
        </p>
        <p className="mt-2 text-xs text-muted">
          ChatGPT can read projects, budgets, actuals, purchase orders, invoices, vendors and contacts.
          Bank feeds and third-party integrations are excluded. Developer mode availability depends on your ChatGPT account.
        </p>
      </details>
      <p className="mt-2 text-xs text-muted">
        Only workspace owners and admins can connect. Each assistant reads with your access, and you can disconnect it here
        at any time.
      </p>

      {connections && connections.length > 0 && (
        <ul className="mt-3 divide-y divide-card-border border border-card-border">
          {connections.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-steel">{row.clientName}</p>
                <p className="text-xs text-muted">
                  connected {when(row.createdAt)}
                  {row.connectedByEmail ? ` by ${row.connectedByEmail}` : ""} ·{" "}
                  {row.lastUsedAt ? `last used ${when(row.lastUsedAt)}` : "not used yet"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => disconnect(row)}
                disabled={busy !== null}
                className={quietButtonClasses}
              >
                {busy === row.id ? "Disconnecting..." : "Disconnect"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
