"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface Props {
  versionVariantId: string;
}

export default function TrafficPackageForm({ versionVariantId }: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [destination, setDestination] = useState("");
  const [specUrl, setSpecUrl] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!destination.trim()) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/traffic/packages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        versionVariantId,
        destination: destination.trim(),
        specUrl: specUrl.trim() || undefined,
        fileUrl: fileUrl.trim() || undefined,
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not package for destination");
      setFormStatus("error");
      return;
    }

    setDestination("");
    setSpecUrl("");
    setFileUrl("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Destination
        </span>
        <input aria-label="Agency, NBC, Meta Ads Manager, YouTube"
          type="text"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Agency, NBC, Meta Ads Manager, YouTube"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Spec URL (optional)
        </span>
        <input aria-label="https://..."
          type="url"
          value={specUrl}
          onChange={(e) => setSpecUrl(e.target.value)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="https://..."
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Delivery file link (optional)
        </span>
        <input aria-label="Link to the file you sent"
          type="url"
          value={fileUrl}
          onChange={(e) => setFileUrl(e.target.value)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Link to the file you sent"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Notes
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending" || !destination.trim()}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Packaging..." : "Create package"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
