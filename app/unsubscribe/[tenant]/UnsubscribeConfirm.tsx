"use client";

import { useState } from "react";

/**
 * The button on the unsubscribe page.
 *
 * The mutation lives behind a click because mail scanners fetch every link in
 * a message; see app/api/blog/[tenant]/unsubscribe/route.ts. Once it succeeds
 * the button is replaced rather than disabled, so the page reads as finished
 * instead of stuck.
 */
export function UnsubscribeConfirm({
  tenantSlug,
  token,
  companyName,
}: {
  tenantSlug: string;
  token: string;
  companyName: string;
}) {
  const [state, setState] = useState<"idle" | "working" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  if (state === "done") {
    return (
      <p className="mt-8 text-sm leading-relaxed text-steel">
        Done. {companyName} will not email you about new posts again. Anything
        else they send you, like an estimate or a call sheet for work you are
        actually on, is separate and is not affected by this.
      </p>
    );
  }

  return (
    <div className="mt-8">
      <button
        type="button"
        disabled={state === "working"}
        onClick={async () => {
          setState("working");
          setError(null);
          try {
            const res = await fetch(
              `/api/blog/${encodeURIComponent(tenantSlug)}/unsubscribe`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ token }),
              },
            );
            if (!res.ok) {
              const body = await res.json().catch(() => null);
              setError(
                (body as { error?: string } | null)?.error ??
                  "That could not be saved. Try again.",
              );
              setState("idle");
              return;
            }
            setState("done");
          } catch {
            setError("That could not be saved. Try again.");
            setState("idle");
          }
        }}
        className="text-[10px] uppercase tracking-widest bg-steel text-black px-4 py-2 rounded transition-colors hover:bg-white disabled:opacity-50"
      >
        {state === "working" ? "Unsubscribing..." : "Unsubscribe"}
      </button>
      {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
    </div>
  );
}

export default UnsubscribeConfirm;
