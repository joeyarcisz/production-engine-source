"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */


import { copyText } from "@/lib/clipboard";
import { useState, useEffect, useCallback } from "react";

type ShareState = {
  enabled: boolean;
  token: string | null;
  url: string | null;
  pdfUrl: string | null;
  expiresAt: string | null;
  expired: boolean;
};

const EXPIRY_CHOICES: { value: "7d" | "30d" | "90d" | "never"; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "never", label: "Never" },
];

export function ShareBookPanel({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [state, setState] = useState<ShareState | null>(null);
  const [expiry, setExpiry] = useState<"7d" | "30d" | "90d" | "never">("30d");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  /**
   * Revoke is why this panel needed a voice.
   *
   * The dialog says the URL will stop working immediately and the producer
   * agrees to it. If the DELETE is refused, nothing on screen changes and
   * nothing is said, so they close the modal believing a link is dead that is
   * still serving the whole production book to anyone holding it. That is the
   * one failure here with a reader on the other end of it.
   *
   * Same wording as ShareDocPanel, because it is the same action.
   */
  const [failure, setFailure] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailure(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/book/share`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        // Without this the modal sits on "Loading…" for as long as anyone is
        // willing to watch it, because state stays null forever.
        setFailure("This book's share settings could not be loaded.");
        return;
      }
      setState(await res.json());
    } catch {
      setFailure("This book's share settings could not be loaded.");
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  const generate = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/book/share`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expiry }),
        },
      );
      if (!res.ok) {
        setFailure("The share link was not created. Nothing has been shared.");
        return;
      }
      setState(await res.json());
    } catch {
      setFailure("The share link was not created. Nothing has been shared.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!confirm("Revoke this share link? The URL will stop working immediately.")) {
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/book/share`,
        { method: "DELETE" },
      );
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
      // Last resort: select the visible input so the user can ⌘C manually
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
            Share Production Book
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
              <p className="text-sm text-chrome leading-relaxed">
                Create a public link to this production book. Anyone with the link
                will be able to view it, no login required. You can revoke the link
                at any time.
              </p>
              <div>
                <label className="block font-heading uppercase tracking-[0.12em] text-[10px] text-muted mb-2">
                  Expires after
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {EXPIRY_CHOICES.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setExpiry(opt.value)}
                      className={`px-2 py-2 text-xs uppercase tracking-[0.1em] font-heading border transition-colors ${
                        expiry === opt.value
                          ? "border-steel text-white bg-card"
                          : "border-card-border text-muted hover:border-steel hover:text-steel"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <button
                onClick={generate}
                disabled={busy}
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
                    {copied ? "Copied!" : "Copy Link"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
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
                <div className="text-right">
                  <a
                    href={state.url!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block whitespace-nowrap text-steel hover:text-white underline decoration-muted"
                  >
                    Open Production Book ↗
                  </a>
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
                      onClick={() => setExpiry(opt.value)}
                      className={`px-2 py-2 text-xs uppercase tracking-[0.1em] font-heading border transition-colors ${
                        expiry === opt.value
                          ? "border-steel text-white bg-card"
                          : "border-card-border text-muted hover:border-steel hover:text-steel"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={generate}
                  disabled={busy}
                  className="w-full py-2 border border-card-border text-steel font-heading uppercase tracking-[0.12em] text-xs hover:border-steel hover:text-white transition-colors disabled:opacity-50"
                >
                  {busy ? "Regenerating…" : "Regenerate link (invalidates previous URL)"}
                </button>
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
