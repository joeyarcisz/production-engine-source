"use client";

import { useState } from "react";
import { copyText } from "@/lib/clipboard";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

/**
 * Email a crew member their W-9 link from wherever the producer notices it is
 * missing. Same route the person's Documents tab uses, so an open request is
 * reused (and re-sent) rather than duplicated, and the reminder sweep follows
 * up on its own.
 */
export default function RequestW9Button({ personId }: { personId: string }) {
  const closed = useProjectClosed();
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);

  // /api/people/[id]/w9-request is person-level, not project-scoped, so it
  // has no closed-job refusal of its own. Hiding here is what stops it.
  if (closed) return null;

  async function send() {
    setState("sending");
    setError(null);
    setFallbackUrl(null);
    try {
      const res = await fetch(`/api/people/${personId}/w9-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ sendEmail: true }),
      });
      if (!res.ok) {
        const clone = res.clone();
        const body = (await clone.json().catch(() => ({}))) as { url?: string };
        if (body.url) setFallbackUrl(body.url);
        throw new ApiMessageError(await readApiError(res, "The W-9 request could not be sent."));
      }
      setState("sent");
    } catch (err) {
      setState("idle");
      setError(displayErrorMessage(err, "The W-9 request could not be sent."));
    }
  }

  if (state === "sent") {
    return <span className="text-xs text-green-400">W-9 request sent</span>;
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={send}
        disabled={state === "sending"}
        className="border border-card-border px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-steel hover:border-steel disabled:opacity-60"
      >
        {state === "sending" ? "Sending..." : "Request W-9"}
      </button>
      {error ? <span className="text-xs text-red-400">{error}</span> : null}
      {fallbackUrl ? (
        <button
          type="button"
          onClick={() => void copyText(fallbackUrl)}
          className="text-xs text-steel underline"
        >
          Copy W-9 link instead
        </button>
      ) : null}
    </span>
  );
}
