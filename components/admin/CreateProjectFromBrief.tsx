"use client";

import { useState } from "react";
import Link from "next/link";

type PromoteResponse = {
  projectId: string;
  href?: string | null;
};

export default function CreateProjectFromBrief({
  briefId,
  label = "Create Project",
  busyLabel = "Creating project...",
}: {
  briefId: string;
  label?: string;
  busyLabel?: string;
}) {
  // One job state: the button stays "sending" until the durable result exists,
  // then flips to a durable "created" success state. Never an intermediate
  // "done" before the project is committed and routable.
  const [status, setStatus] = useState<"idle" | "sending" | "created" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PromoteResponse | null>(null);

  async function promote() {
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(`/api/scope-engine/briefs/${briefId}/promote`, {
        method: "POST",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body?.error ?? "Could not create the project.");
        setStatus("error");
        return;
      }
      const data: PromoteResponse = await res.json();
      setResult(data);
      setStatus("created");
    } catch {
      setError("Could not create the project.");
      setStatus("error");
    }
  }

  if (status === "created" && result) {
    const href = result.href ?? null;
    return (
      <div
        role="status"
        aria-live="polite"
        className="border border-[#3b654d]/40 bg-[#3b654d]/7 p-4 text-left"
      >
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-[#3b654d]">
          Project created
        </p>
        <p className="mt-1 text-sm text-chrome">
          Budget seeded from the accepted estimate. Scope risks and deliverables
          copied.
        </p>
        {href ? (
          <Link
            href={href}
            className="mt-3 inline-block bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
          >
            Open project setup
          </Link>
        ) : (
          // Recovery: the project was created, but no canonical destination
          // came back, so we never send the producer into a broken route.
          <p className="mt-3 text-sm text-amber-200">
            Project created, but the project page could not open. Open it from
            the projects list or repair the link.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="text-right">
      <button
        type="button"
        onClick={promote}
        disabled={status === "sending"}
        className="bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-black disabled:opacity-50"
      >
        {status === "sending" ? busyLabel : label}
      </button>
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
    </div>
  );
}
