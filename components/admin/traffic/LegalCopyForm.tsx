"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface Props {
  versionVariantId: string;
}

export default function LegalCopyForm({ versionVariantId }: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [label, setLabel] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [substantiationUrl, setSubstantiationUrl] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim() || !bodyText.trim()) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/traffic/legal-copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        versionVariantId,
        label: label.trim(),
        bodyText: bodyText.trim(),
        substantiationUrl: substantiationUrl.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not create legal supers");
      setFormStatus("error");
      return;
    }

    setLabel("");
    setBodyText("");
    setSubstantiationUrl("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Label</span>
        <input aria-label="Standard, Regulated v2, Pharma disclaimer"
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Standard, Regulated v2, Pharma disclaimer"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Body text</span>
        <textarea aria-label="Full legal supers text as it will appear on delivery."
          value={bodyText}
          onChange={(e) => setBodyText(e.target.value)}
          required
          rows={6}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
          placeholder="Full legal supers text as it will appear on delivery."
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Claim backup link (optional)
        </span>
        <input aria-label="https://..."
          type="url"
          value={substantiationUrl}
          onChange={(e) => setSubstantiationUrl(e.target.value)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="https://..."
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending" || !label.trim() || !bodyText.trim()}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Saving..." : "Add legal supers"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
