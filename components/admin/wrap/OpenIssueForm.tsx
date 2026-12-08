"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { WrapIssueSeverity } from "@prisma/client";
import OwnerSelect from "@/components/admin/OwnerSelect";

interface Props {
  projectId: string;
}

const SEVERITY_LABELS: Record<WrapIssueSeverity, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

export default function OpenIssueForm({ projectId }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<WrapIssueSeverity>("medium");
  const [ownerUserId, setOwnerUserId] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/wrap/open-issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        title: title.trim(),
        description: description.trim() || undefined,
        severity,
        ownerUserId: ownerUserId || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not open issue");
      setFormStatus("error");
      return;
    }

    setTitle("");
    setDescription("");
    setSeverity("medium");
    setOwnerUserId("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Title
        </span>
        <input aria-label="Missing COI from grip vendor, etc."
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Missing COI from grip vendor, etc."
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Description
        </span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Severity
          </span>
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value as WrapIssueSeverity)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          >
            {(Object.keys(SEVERITY_LABELS) as WrapIssueSeverity[]).map((s) => (
              <option key={s} value={s}>
                {SEVERITY_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        {/* Who on the workspace owns settling this. It asked for an "Owner
            user ID" as free text, which a producer cannot know, and the tables
            then printed the first eight characters of whatever was typed. */}
        <OwnerSelect value={ownerUserId} onChange={setOwnerUserId} />
      </div>

      <button
        type="submit"
        disabled={formStatus === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Opening..." : "Open issue"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
