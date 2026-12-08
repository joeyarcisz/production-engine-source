"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Brings a manually-created project into Project Engine. POSTs to the
 * project -> brief seed route, then routes the producer into the brief
 * workspace where scope + estimate generation lives. Idempotent server-side:
 * if a brief already exists for the project, it returns that one.
 */
export default function SeedBriefButton({
  projectId,
  label = "Run through Bids",
}: {
  projectId: string;
  label?: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");

  async function run() {
    setStatus("sending");
    try {
      const res = await fetch(
        `/api/scope-engine/projects/${projectId}/seed-brief`,
        { method: "POST" },
      );
      if (!res.ok) {
        setStatus("error");
        return;
      }
      const data = (await res.json()) as { briefId?: string };
      if (!data.briefId) {
        setStatus("error");
        return;
      }
      router.push(`/app/project-engine/briefs/${data.briefId}`);
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={run}
        disabled={status === "sending"}
        className="bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black disabled:opacity-50"
      >
        {status === "sending" ? "Bringing in..." : label}
      </button>
      {status === "error" && (
        <p className="text-xs text-red-300">
          Could not seed the brief. Try again.
        </p>
      )}
    </div>
  );
}
