"use client";

import { useEffect, useRef, useState } from "react";
import { copyText, selectElementText } from "@/lib/clipboard";
import { formatAdminDate } from "@/lib/dates";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

/**
 * Workspace API tokens for Production Engine's MCP server and, when it is
 * open, the REST API at /api/v1. A token is shown once, right after it is
 * made, with the command that connects Claude Code to it; after that only its
 * first characters are listed, with its REST scopes and expiry.
 */

type TokenRow = {
  id: string;
  name: string;
  tokenPrefix: string;
  access: string;
  scopes: string[];
  expiresAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  createdByEmail: string | null;
};

const quietButtonClasses =
  "border border-card-border px-3 py-1.5 text-xs uppercase tracking-widest text-chrome hover:text-white transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]";

export function claudeCodeCommand(origin: string, token: string) {
  return `claude mcp add --transport http production-engine ${origin}/api/mcp --header "Authorization: Bearer ${token}"`;
}

function when(value: string) {
  return formatAdminDate(value, { year: "numeric", month: "short", day: "numeric" });
}

/** A REST scope the form can grant, with its plain-words description. */
export type RestScopeOption = { scope: string; description: string };

const EXPIRY_CHOICES = [
  { value: "never", label: "Never expires", days: null },
  { value: "30", label: "Expires in 30 days", days: 30 },
  { value: "90", label: "Expires in 90 days", days: 90 },
  { value: "365", label: "Expires in 1 year", days: 365 },
] as const;

type ExpiryChoice = (typeof EXPIRY_CHOICES)[number]["value"];

function expiryInstant(choice: ExpiryChoice): string | null {
  const days = EXPIRY_CHOICES.find((option) => option.value === choice)?.days ?? null;
  return days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString();
}

function expiryLabel(expiresAt: string | null): string {
  if (!expiresAt) return "never expires";
  return new Date(expiresAt).getTime() <= Date.now() ? `expired ${when(expiresAt)}` : `expires ${when(expiresAt)}`;
}

/**
 * `restScopes` is null while the REST API is switched off (API_V1_ENABLED):
 * the form then makes MCP tokens exactly as before, with an optional expiry.
 */
export default function ApiTokensCard({ restScopes = null }: { restScopes?: RestScopeOption[] | null }) {
  const [tokens, setTokens] = useState<TokenRow[] | null>(null);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>([]);
  const [expiry, setExpiry] = useState<ExpiryChoice>("never");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState<"token" | "command" | null>(null);
  const tokenRef = useRef<HTMLElement>(null);
  const commandRef = useRef<HTMLElement>(null);
  // Read at render: the block that uses it only appears after a click, so it
  // is never part of the server render and cannot mismatch on hydration.
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/integrations/api-tokens");
        if (!res.ok) throw new ApiMessageError(await readApiError(res, "API tokens could not load."));
        const body = (await res.json()) as { tokens: TokenRow[] };
        if (!cancelled) setTokens(body.tokens);
      } catch (err) {
        if (!cancelled) setError(displayErrorMessage(err, "API tokens could not load."));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create");
    setError("");
    setCopied(null);
    try {
      const res = await fetch("/api/admin/integrations/api-tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, scopes, expiresAt: expiryInstant(expiry) }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The token could not be created."));
      const body = (await res.json()) as { token: string; tokens: TokenRow[] };
      setFresh({ name: name.trim(), token: body.token });
      setTokens(body.tokens);
      setName("");
      setScopes([]);
      setExpiry("never");
    } catch (err) {
      setError(displayErrorMessage(err, "The token could not be created."));
    } finally {
      setBusy(null);
    }
  }

  function toggleScope(scope: string, on: boolean) {
    setScopes((current) => (on ? [...new Set([...current, scope])] : current.filter((held) => held !== scope)));
  }

  const readScopes = (restScopes ?? []).map((option) => option.scope).filter((scope) => scope.endsWith(":read"));

  async function revoke(row: TokenRow) {
    setBusy(row.id);
    setError("");
    try {
      const res = await fetch(`/api/admin/integrations/api-tokens/${row.id}`, { method: "DELETE" });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The token could not be revoked."));
      setTokens(((await res.json()) as { tokens: TokenRow[] }).tokens);
    } catch (err) {
      setError(displayErrorMessage(err, "The token could not be revoked."));
    } finally {
      setBusy(null);
    }
  }

  async function copy(kind: "token" | "command", value: string) {
    setError("");
    if (await copyText(value)) {
      setCopied(kind);
      return;
    }
    // Both copy routes failed. The token is shown only once, so do the
    // fiddly half of copying by hand: select it, leaving one keystroke.
    setCopied(null);
    const what = kind === "token" ? "token" : "command";
    if (selectElementText(kind === "token" ? tokenRef.current : commandRef.current)) {
      setError(`Copy did not work in this browser. The ${what} is selected, so press Cmd+C (Ctrl+C on Windows) to copy it.`);
    } else {
      setError(`Copy did not work in this browser. Select the ${what} and copy it instead.`);
    }
  }

  return (
    <section id="connect-api" className="mt-3 scroll-mt-24 rounded-lg border border-card-border bg-card px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="font-heading text-base text-steel">API tokens for developers</h2>
        <p className="text-xs text-muted">
          For Claude Code, Cursor and other MCP clients that take a token instead of a sign-in
          {restScopes ? ", and for software that calls the REST API with the scopes you choose" : ""}. Read-only, and acts
          as the admin who made it. To connect the Claude app, use Connect Claude above.
        </p>
      </div>

      {error && (
        <div role="alert" className="mt-2 px-3 py-2 text-xs bg-red-400/10 border border-red-400/30 text-red-400">
          {error}
        </div>
      )}

      {fresh && (
        <div className="mt-2 space-y-2 border border-steel/40 p-3">
          <p className="text-sm text-steel">
            Copy the token for {fresh.name} now. Production Engine keeps only a fingerprint of it,
            so this is the only time it is shown.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <code ref={tokenRef} className="min-w-0 flex-1 select-all break-all bg-card px-3 py-2 text-xs text-steel">
              {fresh.token}
            </code>
            <button type="button" onClick={() => copy("token", fresh.token)} className={quietButtonClasses}>
              {copied === "token" ? "Copied" : "Copy token"}
            </button>
          </div>
          <p className="text-xs text-muted">To connect Claude Code, run this in a terminal:</p>
          <div className="flex flex-wrap items-center gap-3">
            <code ref={commandRef} className="min-w-0 flex-1 select-all break-all bg-card px-3 py-2 text-xs text-steel">
              {claudeCodeCommand(origin, fresh.token)}
            </code>
            <button
              type="button"
              onClick={() => copy("command", claudeCodeCommand(origin, fresh.token))}
              className={quietButtonClasses}
            >
              {copied === "command" ? "Copied" : "Copy command"}
            </button>
          </div>
          <p className="text-xs text-muted">
            Other clients: server URL {origin}/api/mcp, header Authorization: Bearer and the token.
          </p>
          <button type="button" onClick={() => setFresh(null)} className={quietButtonClasses}>
            I saved it
          </button>
        </div>
      )}

      <details className="mt-1">
      <summary className="cursor-pointer text-xs text-steel">
        Create a token
        {/* The empty state rides on this line instead of a line of its own. */}
        {tokens === null ? (
          <span className="ml-2 text-muted">Loading tokens...</span>
        ) : tokens.length === 0 ? (
          <span className="ml-2 text-muted">No tokens yet.</span>
        ) : null}
      </summary>
      <form onSubmit={create} className="mt-2 max-w-xl space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-48">
            <label htmlFor="api-token-name" className="sr-only">
              New token name
            </label>
            <input
              id="api-token-name"
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              placeholder="Claude on my laptop"
              className="w-full bg-transparent border border-card-border rounded px-2 py-1 text-steel text-xs"
            />
          </div>
          <label htmlFor="api-token-expiry" className="sr-only">
            Expiry
          </label>
          <select
            id="api-token-expiry"
            value={expiry}
            onChange={(event) => setExpiry(event.target.value as ExpiryChoice)}
            className="bg-transparent border border-card-border rounded px-2 py-1 text-steel text-xs"
          >
            {EXPIRY_CHOICES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button type="submit" disabled={!name.trim() || busy !== null} className="bg-steel px-3 py-1 text-xs font-semibold text-black transition-colors hover:bg-steel/80 disabled:opacity-50">
            {busy === "create" ? "Creating..." : "Create token"}
          </button>
        </div>
        {restScopes && restScopes.length > 0 && (
          <fieldset className="border border-card-border px-3 py-2">
            <legend className="px-1 text-xs text-steel">REST API scopes</legend>
            <p className="text-xs text-muted">
              Leave all unchecked for an MCP-only token. Each scope opens part of the REST API; see the developer docs.
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setScopes(readScopes)}
                className={quietButtonClasses}
              >
                All read scopes
              </button>
              <button type="button" onClick={() => setScopes([])} className={quietButtonClasses}>
                Clear
              </button>
            </div>
            <ul className="mt-2 space-y-1">
              {restScopes.map((option) => {
                const inputId = `api-token-scope-${option.scope.replace(":", "-")}`;
                return (
                  <li key={option.scope} className="flex items-start gap-2">
                    <input
                      id={inputId}
                      type="checkbox"
                      checked={scopes.includes(option.scope)}
                      onChange={(event) => toggleScope(option.scope, event.target.checked)}
                      className="mt-0.5"
                    />
                    <label htmlFor={inputId} className="min-w-0 text-xs">
                      <code className="text-steel">{option.scope}</code>{" "}
                      <span className="text-muted">{option.description}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
      </form>
      </details>

      {tokens && tokens.length > 0 && (
        <ul className="mt-2 divide-y divide-card-border border border-card-border">
          {tokens.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-steel">{row.name}</p>
                <p className="text-xs text-muted">
                  {row.tokenPrefix}... · made {when(row.createdAt)}
                  {row.createdByEmail ? ` by ${row.createdByEmail}` : ""} ·{" "}
                  {row.lastUsedAt ? `last used ${when(row.lastUsedAt)}` : "never used"} · {expiryLabel(row.expiresAt)}
                </p>
                {(restScopes || row.scopes.length > 0) && (
                  <p className="text-xs text-muted">
                    REST scopes:{" "}
                    {row.scopes.length > 0 ? (
                      row.scopes.map((scope) => (
                        <code key={scope} className="mr-1 text-steel">
                          {scope}
                        </code>
                      ))
                    ) : (
                      "none (MCP only)"
                    )}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => revoke(row)}
                disabled={busy !== null}
                className={quietButtonClasses}
              >
                {busy === row.id ? "Revoking..." : "Revoke"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
