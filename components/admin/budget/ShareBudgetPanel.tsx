"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   Same fetch-into-state shape as components/production-book/ShareBookPanel,
   which PE's stricter compiler rule flags. Kept consistent with its sibling
   rather than diverging one of the two share panels. */

import { copyText } from "@/lib/clipboard";
import { useState, useEffect, useCallback } from "react";
import { REVOKE_FAILED } from "@/app/app/production/projects/[id]/book/ClosedJobLinkRevokes";

type ShareState = {
  enabled: boolean;
  token: string | null;
  url: string | null;
  expiresAt: string | null;
  expired: boolean;
};

type Expiry = "7d" | "30d" | "90d" | "never";

const EXPIRY_CHOICES: { value: Expiry; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "never", label: "Never" },
];

/**
 * Share a project budget as a public link.
 *
 * The disclosure below is not decoration. A producer is about to send cost
 * detail outside the company, and the one thing they need to know before
 * clicking is which numbers travel. Saying it here, next to the button, is
 * cheaper than asking them to trust that the page does the right thing.
 */
export function ShareBudgetPanel({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [state, setState] = useState<ShareState | null>(null);
  const [expiry, setExpiry] = useState<Expiry>("30d");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const endpoint = `/api/production/projects/${projectId}/budget/share`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      if (res.ok) setState(await res.json());
      else if (res.status === 404)
        setError("This project has no budget yet, so there is nothing to share.");
      else setError("Could not load the share link. Try again.");
    } catch {
      setError("Could not load the share link. Try again.");
    }
  }, [endpoint]);

  useEffect(() => {
    load();
  }, [load]);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiry }),
      });
      if (res.ok) setState(await res.json());
      else setError("Could not create the link. Try again.");
    } catch {
      setError("Could not create the link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (
      !window.confirm(
        "Revoke this budget link? Anyone holding the URL loses access immediately.",
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // A refusal leaves the link serving the budget, so it says the link is
      // still live, in the words every other share revoke uses.
      const res = await fetch(endpoint, { method: "DELETE" });
      if (res.ok) setState(await res.json());
      else setError(REVOKE_FAILED);
    } catch {
      setError(REVOKE_FAILED);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!state?.url) return;
    if (await copyText(state.url)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } else {
      const input = document.querySelector<HTMLInputElement>(
        'input[data-budget-share-url="1"]',
      );
      if (input) {
        input.focus();
        input.select();
      }
      setError("Could not copy automatically. Select the link and copy it.");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg border border-card-border bg-card">
        <header className="flex items-center justify-between border-b border-card-border px-5 py-4">
          <h2 className="font-heading text-sm uppercase tracking-[0.14em] text-white">
            Share Budget
          </h2>
          <button
            onClick={onClose}
            className="text-lg leading-none text-muted hover:text-white"
            aria-label="Close"
          >
            ×
          </button>
        </header>

        <div className="space-y-5 p-5">
          <div className="border border-card-border/70 bg-black/30 p-3">
            <p className="font-heading text-[10px] uppercase tracking-[0.12em] text-muted">
              What the recipient sees
            </p>
            <p className="mt-2 text-xs leading-relaxed text-chrome">
              Every line item with its billed amount, the category subtotals,
              and insurance, contingency, and production fee down to the total.
            </p>
            <p className="mt-3 font-heading text-[10px] uppercase tracking-[0.12em] text-muted">
              What stays private
            </p>
            <p className="mt-2 text-xs leading-relaxed text-chrome">
              Your rates before markup, your markup, the contracted amount and
              internal budget, margin, actuals and variance, payroll burden,
              and any notes on a line.
            </p>
          </div>

          {error ? (
            <p role="alert" className="text-xs text-red-300">
              {error}
            </p>
          ) : null}

          {!state ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : !state.enabled ? (
            <>
              <p className="text-sm leading-relaxed text-chrome">
                Create a public link to this budget. Anyone with the link can
                view it, no login required. You can revoke it at any time.
              </p>
              <ExpiryPicker value={expiry} onChange={setExpiry} />
              <button
                onClick={generate}
                disabled={busy}
                className="w-full border border-steel py-3 font-heading text-xs uppercase tracking-[0.14em] text-white transition-colors hover:bg-steel hover:text-black disabled:opacity-50"
              >
                {busy ? "Generating…" : "Create share link"}
              </button>
            </>
          ) : (
            <>
              {state.expired ? (
                <div className="border border-red-900/60 px-3 py-2 font-heading text-xs uppercase tracking-[0.1em] text-red-400">
                  Link expired
                </div>
              ) : null}

              <div>
                <label className="mb-2 block font-heading text-[10px] uppercase tracking-[0.12em] text-muted">
                  Public URL
                </label>
                <div className="flex gap-2">
                  <input
                    readOnly
                    data-budget-share-url="1"
                    value={state.url ?? ""}
                    className="flex-1 truncate border border-card-border bg-black px-3 py-2 font-mono text-sm text-steel"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button
                    onClick={copy}
                    className="whitespace-nowrap border border-steel px-3 py-2 font-heading text-xs uppercase tracking-[0.12em] text-white transition-colors hover:bg-steel hover:text-black"
                  >
                    {copied ? "Copied!" : "Copy Link"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="mb-1 font-heading text-[10px] uppercase tracking-[0.12em] text-muted">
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
                    href={state.url ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block whitespace-nowrap text-steel underline decoration-muted hover:text-white"
                  >
                    Open budget ↗
                  </a>
                </div>
              </div>

              <div>
                <label className="mb-2 block font-heading text-[10px] uppercase tracking-[0.12em] text-muted">
                  Rotate expiry
                </label>
                <ExpiryPicker value={expiry} onChange={setExpiry} />
                <button
                  onClick={generate}
                  disabled={busy}
                  className="mt-2 w-full border border-card-border py-2 font-heading text-xs uppercase tracking-[0.12em] text-steel transition-colors hover:border-steel hover:text-white disabled:opacity-50"
                >
                  {busy
                    ? "Regenerating…"
                    : "Regenerate link (invalidates previous URL)"}
                </button>
              </div>

              <div className="border-t border-card-border pt-3">
                <button
                  onClick={revoke}
                  disabled={busy}
                  className="w-full border border-red-900/60 py-2 font-heading text-xs uppercase tracking-[0.12em] text-red-400 transition-colors hover:bg-red-900/30 disabled:opacity-50"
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

function ExpiryPicker({
  value,
  onChange,
}: {
  value: Expiry;
  onChange: (next: Expiry) => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-1">
      {EXPIRY_CHOICES.map((option) => (
        <button
          key={option.value}
          onClick={() => onChange(option.value)}
          className={`border px-2 py-2 font-heading text-xs uppercase tracking-[0.1em] transition-colors ${
            value === option.value
              ? "border-steel bg-card text-white"
              : "border-card-border text-muted hover:border-steel hover:text-steel"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
