"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { SetIssueSeverity } from "@prisma/client";

interface Props {
  projectId: string;
  dprId?: string;
  /**
   * True once the parent report is wrapped. Never set on the standalone
   * /shoot/issues surface, which logs with no report attached.
   */
  disabled?: boolean;
}

const SEVERITY_LABELS: Record<SetIssueSeverity, string> = {
  info: "Info",
  warning: "Warning",
  safety_critical: "Safety critical",
};

export default function SetIssueForm({
  projectId,
  dprId,
  disabled = false,
}: Props) {
  const router = useRouter();
  const [severity, setSeverity] = useState<SetIssueSeverity>("info");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    if (!title.trim()) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/shoot/set-issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        dprId: dprId ?? undefined,
        severity,
        title: title.trim(),
        description: description.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not log set issue");
      setFormStatus("error");
      return;
    }

    setSeverity("info");
    setTitle("");
    setDescription("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Severity</span>
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value as SetIssueSeverity)}
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel disabled:opacity-50"
        >
          {(Object.keys(SEVERITY_LABELS) as SetIssueSeverity[]).map((s) => (
            <option key={s} value={s}>
              {SEVERITY_LABELS[s]}
            </option>
          ))}
        </select>
      </label>

      {severity === "safety_critical" && (
        <div className="border border-red-500/40 bg-red-500/10 rounded p-3 text-xs text-red-300">
          This will create an approval hold on the project. Producer must clear the hold before
          related approvals proceed.
        </div>
      )}

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Title</span>
        <input aria-label="Brief description of the issue"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel disabled:opacity-50"
          placeholder="Brief description of the issue"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Description</span>
        <textarea aria-label="What happened, who is affected, what is the proposed mitigation"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
          placeholder="What happened, who is affected, what is the proposed mitigation"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending" || disabled}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Logging..." : "Log set issue"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
