"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface Props {
  deliverableId: string;
}

export type AssetIdentifierKind =
  | "ad_id"
  | "isci"
  | "house_number"
  | "youtube_id"
  | "meta_id"
  | "tiktok_id"
  | "other";

/**
 * The single label map for asset identifier ("spot code") kinds. `kind` is a
 * plain string column, not a Prisma enum, so this also carries the fallback
 * for any value outside this list at the display sites that reuse it.
 */
export const ASSET_IDENTIFIER_KIND_LABELS: Record<AssetIdentifierKind, string> = {
  ad_id: "Ad-ID",
  isci: "ISCI",
  house_number: "House number",
  youtube_id: "YouTube ID",
  meta_id: "Meta ID",
  tiktok_id: "TikTok ID",
  other: "Other",
};

const KIND_OPTIONS = (
  Object.keys(ASSET_IDENTIFIER_KIND_LABELS) as AssetIdentifierKind[]
).map((value) => ({ value, label: ASSET_IDENTIFIER_KIND_LABELS[value] }));

export default function AssetIdentifierForm({ deliverableId }: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [kind, setKind] = useState<string>("ad_id");
  const [value, setValue] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!value.trim()) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/traffic/asset-identifiers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deliverableId,
        kind,
        value: value.trim(),
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not add spot code");
      setFormStatus("error");
      return;
    }

    setKind("ad_id");
    setValue("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Kind
          </span>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          >
            {KIND_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block flex-1 min-w-[14rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Value
          </span>
          <input aria-label="ABCDE1234H"
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            placeholder="ABCDE1234H"
          />
        </label>
      </div>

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
        disabled={formStatus === "sending" || !value.trim()}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Adding..." : "Add spot code"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
