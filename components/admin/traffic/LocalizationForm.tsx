"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

export type LocalizationKind = "subtitle" | "dub" | "voiceover" | "caption";

export const KIND_LABELS: Record<LocalizationKind, string> = {
  subtitle: "Subtitle",
  dub: "Dub",
  voiceover: "Voiceover",
  caption: "Caption",
};

interface Props {
  versionVariantId: string;
}

export default function LocalizationForm({ versionVariantId }: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [language, setLanguage] = useState("");
  const [kind, setKind] = useState<LocalizationKind>("subtitle");
  const [fileUrl, setFileUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!language.trim()) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/traffic/localizations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        versionVariantId,
        language: language.trim(),
        kind,
        fileUrl: fileUrl.trim() || undefined,
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not add language version");
      setFormStatus("error");
      return;
    }

    setLanguage("");
    setKind("subtitle");
    setFileUrl("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Language
          </span>
          <input aria-label="es, pt-br, ja"
            type="text"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            placeholder="es, pt-br, ja"
          />
        </label>
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Kind
          </span>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as LocalizationKind)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          >
            {(Object.keys(KIND_LABELS) as LocalizationKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          File URL (optional)
        </span>
        <input aria-label="https://..."
          type="url"
          value={fileUrl}
          onChange={(e) => setFileUrl(e.target.value)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="https://..."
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
        disabled={formStatus === "sending" || !language.trim()}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Adding..." : "Add language version"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
