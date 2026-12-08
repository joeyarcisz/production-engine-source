"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 2): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */

/**
 * Generic share-link modal for any doc type with a token-based public URL.
 *
 * Parameterize with the admin API path and a display label. The API must
 * implement GET/POST/DELETE and return the ShareState shape from
 * lib/share-tokens.ts (the server passes the request through so URLs are
 * built from the request host).
 *
 * Example:
 *   <ShareDocPanel
 *     apiPath={`/api/production/callsheets/${id}/share`}
 *     docLabel="Call Sheet"
 *     onClose={...}
 *   />
 */
import { useState, useEffect, useCallback } from "react";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
import { copyText } from "@/lib/clipboard";
import {
  CLOSED_JOB_SHARE_REFUSAL,
  SHARE_LINK_NOT_CREATED,
  shareLinkCreateFailure,
} from "@/lib/share-link-failure";

type ShareState = {
  enabled: boolean;
  token: string | null;
  url: string | null;
  expiresAt: string | null;
  expired: boolean;
};

const EXPIRY_CHOICES: { value: "7d" | "30d" | "90d" | "never"; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "never", label: "Never" },
];

export function ShareDocPanel({
  apiPath,
  docLabel,
  onClose,
  projectClosed = false,
}: {
  apiPath: string;
  docLabel: string;
  onClose: () => void;
  /**
   * For a caller outside the project shell (a brief) that knows its linked
   * job is closed. Inside the shell, ProjectClosedContext already says so.
   */
  projectClosed?: boolean;
}) {
  const [state, setState] = useState<ShareState | null>(null);
  const [expiry, setExpiry] = useState<"7d" | "30d" | "90d" | "never">("30d");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // A closed job refuses a new or rotated link with a 409
  // (lib/share-route-handler.ts), so both are disabled with that reason.
  // Revoke stays open because cutting a link after close is the safety
  // action.
  const closed = useProjectClosed() || projectClosed;
  /**
   * Revoke is why this panel needed a voice.
   *
   * The dialog says the URL will stop working immediately and the producer
   * agrees to it. If the DELETE is refused, nothing on screen changes and
   * nothing is said, so they close the modal believing a link is dead that is
   * still serving the document to anyone holding it. That is the one failure
   * here with a reader on the other end of it.
   *
   * generate was the mirror image: the panel stayed on "Create share link"
   * with no reason given, which reads as a mis-click rather than a refusal.
   *
   * A refused create on a closed job now shows the server's reason, because
   * the 409 carries the way out (reopen the job) and the generic line hid
   * it.
   */
  const [failure, setFailure] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailure(null);
    try {
      const res = await fetch(apiPath, { cache: "no-store" });
      if (!res.ok) {
        // Without this the modal sits on "Loading…" for as long as anyone is
        // willing to watch it, because state stays null forever.
        setFailure(`This ${docLabel.toLowerCase()}'s share settings could not be loaded.`);
        return;
      }
      setState(await res.json());
    } catch {
      setFailure(`This ${docLabel.toLowerCase()}'s share settings could not be loaded.`);
    }
  }, [apiPath, docLabel]);

  useEffect(() => {
    load();
  }, [load]);

  const generate = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const res = await fetch(apiPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiry }),
      });
      if (!res.ok) {
        setFailure(await shareLinkCreateFailure(res));
        return;
      }
      setState(await res.json());
    } catch {
      setFailure(SHARE_LINK_NOT_CREATED);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (
      !confirm(
        `Revoke this ${docLabel.toLowerCase()} share link? The URL will stop working immediately.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const res = await fetch(apiPath, { method: "DELETE" });
      if (!res.ok) {
        setFailure(
          "The link was not revoked and is still live. Anyone holding the URL can still open it.",
        );
        return;
      }
      setState(await res.json());
    } catch {
      setFailure(
        "The link was not revoked and is still live. Anyone holding the URL can still open it.",
      );
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!state?.url) return;
    const url = state.url;
    const ok = await copyText(url);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } else {
      const input = document.querySelector<HTMLInputElement>(
        'input[data-share-url="1"]',
      );
      if (input) {
        input.focus();
        input.select();
      }
      alert("Couldn't auto-copy. Select the link and copy it manually.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-card border border-card-border">
        <header className="flex items-center justify-between px-5 py-4 border-b border-card-border">
          <h2 className="font-heading uppercase tracking-[0.14em] text-sm text-white">
            Share {docLabel}
          </h2>
          <button
            onClick={onClose}
            className="text-muted hover:text-white text-lg leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </header>

        <div className="p-5 space-y-5">
          {failure && (
            <p
              role="alert"
              className="border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-xs leading-relaxed text-red-300"
            >
              {failure}
            </p>
          )}
          {!state ? (
            failure ? (
              <button
                onClick={load}
                className="text-xs uppercase tracking-[0.12em] font-heading text-steel hover:underline"
              >
                Try again
              </button>
            ) : (
              <p className="text-sm text-muted">Loading…</p>
            )
          ) : !state.enabled ? (
            <>
              {closed ? (
                <p className="text-sm text-chrome leading-relaxed">{CLOSED_JOB_SHARE_REFUSAL}</p>
              ) : (
                <>
                  <p className="text-sm text-chrome leading-relaxed">
                    Create a public link to this {docLabel.toLowerCase()}. Anyone
                    with the link can view it, no login required. You can revoke
                    the link at any time.
                  </p>
                  <div>
                    <label className="block font-heading uppercase tracking-[0.12em] text-[10px] text-muted mb-2">
                      Expires after
                    </label>
                    <div className="grid grid-cols-4 gap-1">
                      {EXPIRY_CHOICES.map((opt) => (
                        <button
                          key={opt.value}
                          aria-pressed={expiry === opt.value}
                          onClick={() => setExpiry(opt.value)}
                          className={`px-2 py-2 text-xs uppercase tracking-[0.1em] font-heading border transition-colors ${
                            expiry === opt.value
                              ? "border-amber-700 bg-amber-700/15 text-amber-700 font-semibold"
                              : "border-card-border text-muted hover:border-steel hover:text-steel"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
              <button
                onClick={generate}
                disabled={busy || closed}
                className="w-full py-3 border border-steel text-white font-heading uppercase tracking-[0.14em] text-xs hover:bg-steel hover:text-black transition-colors disabled:opacity-50"
              >
                {busy ? "Generating…" : "Create share link"}
              </button>
            </>
          ) : (
            <>
              {state.expired && (
                <div className="px-3 py-2 border border-red-900/60 text-red-400 text-xs font-heading uppercase tracking-[0.1em]">
                  Link expired
                </div>
              )}

              <div>
                <label className="block font-heading uppercase tracking-[0.12em] text-[10px] text-muted mb-2">
                  Public URL
                </label>
                <div className="flex gap-2">
                  <input
                    readOnly
                    data-share-url="1"
                    value={state.url ?? ""}
                    className="flex-1 bg-black border border-card-border text-steel text-sm px-3 py-2 font-mono truncate"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button
                    onClick={copy}
                    className="px-3 py-2 border border-steel text-white text-xs font-heading uppercase tracking-[0.12em] hover:bg-steel hover:text-black transition-colors whitespace-nowrap"
                  >
                    {copied ? "Copied!" : "Copy"}
                  </button>
                  <a
                    href={state.url ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 border border-steel text-white text-xs font-heading uppercase tracking-[0.12em] hover:bg-steel hover:text-black transition-colors whitespace-nowrap"
                  >
                    Open ↗
                  </a>
                </div>
              </div>

              <div className="text-xs">
                <div className="font-heading uppercase tracking-[0.12em] text-[10px] text-muted mb-1">
                  Expires
                </div>
                <div className="text-steel">
                  {state.expiresAt
                    ? new Date(state.expiresAt).toLocaleDateString("en-US", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })
                    : "Never"}
                </div>
              </div>

              <div>
                <label className="block font-heading uppercase tracking-[0.12em] text-[10px] text-muted mb-2">
                  Rotate expiry
                </label>
                <div className="grid grid-cols-4 gap-1 mb-2">
                  {EXPIRY_CHOICES.map((opt) => (
                    <button
                      key={opt.value}
                      aria-pressed={expiry === opt.value}
                      onClick={() => setExpiry(opt.value)}
                      className={`px-2 py-2 text-xs uppercase tracking-[0.1em] font-heading border transition-colors ${
                        expiry === opt.value
                          ? "border-amber-700 bg-amber-700/15 text-amber-700 font-semibold"
                          : "border-card-border text-muted hover:border-steel hover:text-steel"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={generate}
                  disabled={busy || closed}
                  className="w-full py-2 border border-card-border text-steel font-heading uppercase tracking-[0.12em] text-xs hover:border-steel hover:text-white transition-colors disabled:opacity-50"
                >
                  {busy ? "Rotating…" : "Rotate link (invalidates previous URL)"}
                </button>
                {closed && (
                  <p className="text-xs text-muted leading-relaxed">{CLOSED_JOB_SHARE_REFUSAL}</p>
                )}
              </div>

              <div className="pt-3 border-t border-card-border">
                <button
                  onClick={revoke}
                  disabled={busy}
                  className="w-full py-2 border border-red-900/60 text-red-400 font-heading uppercase tracking-[0.12em] text-xs hover:bg-red-900/30 transition-colors disabled:opacity-50"
                >
                  Revoke share link
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
